import express from 'express'
import bcrypt from 'bcryptjs'
import pool from '../config.js'
import { authRequired } from '../middleware/auth.js'

// 允许通过通用 CRUD 访问的表（白名单，与 database/schema.sql 的 41 张表一致）
// pk 为该表的主键列名，用于按主键查/改/删
const TABLES = {
  users: { pk: 'id' },
  roles: { pk: 'id' },
  tenants: { pk: 'id' },
  rolePermissions: { pk: 'roleCode' },
  notifications: { pk: 'id' },
  loginLogs: { pk: 'id' },
  operationLogs: { pk: 'id' },
  iotDevices: { pk: 'id' },
  controlDeviceGroups: { pk: 'park' },
  linkageStrategies: { pk: 'id' },
  sceneTemplates: { pk: 'id' },
  controlGroups: { pk: 'id' },
  fertilizerFormulas: { pk: 'id' },
  fertilizerMachines: { pk: 'id' },
  controlLogs: { pk: 'id' },
  parkSummaries: { pk: 'name' },
  gisParks: { pk: 'id' },
  utilityByPark: { pk: 'name' },
  alarmStatisticsSummary: { pk: 'id' },
  realtimeMetrics: { pk: 'id' },
  alarmRules: { pk: 'id' },
  alarmRealtimeList: { pk: 'id' },
  alarmHistoryList: { pk: 'id' },
  farmPlots: { pk: 'id' },
  farmers: { pk: 'id' },
  farmPlans: { pk: 'id' },
  farmWorkOrders: { pk: 'id' },
  farmRecords: { pk: 'id' },
  farmWorkMessages: { pk: 'id' },
  farmMaterials: { pk: 'id' },
  farmPurchases: { pk: 'id' },
  farmHarvest: { pk: 'id' },
  deviceWorkOrders: { pk: 'id' },
  salesProducts: { pk: 'id' },
  salesCustomers: { pk: 'id' },
  salesOrders: { pk: 'id' },
  salesShipments: { pk: 'id' },
  knowledgeCategories: { pk: 'id' },
  knowledgeExperts: { pk: 'id' },
  knowledgeArticles: { pk: 'id' },
  pestLibrary: { pk: 'id' },
}

const router = express.Router()
router.use(authRequired)
router.use(async (req, res, next) => {
  try {
    const [rows] = await pool.query(
      'SELECT id, username, name, roleCode, status FROM users WHERE id = ?',
      [req.user.id],
    )
    if (!rows.length || Number(rows[0].status) !== 1) {
      return res.status(401).json({ code: 401, message: '账号已失效', data: null })
    }
    req.actor = rows[0]
    return next()
  } catch (error) {
    return next(error)
  }
})

const SAFE_COL = /^[A-Za-z0-9_]+$/

const ADMIN_ONLY_TABLES = new Set([
  'users', 'roles', 'tenants', 'rolePermissions', 'loginLogs', 'operationLogs',
])

const ROLE_WRITE_TABLES = {
  operator: new Set([
    'iotDevices', 'deviceWorkOrders', 'farmWorkOrders', 'farmRecords', 'farmWorkMessages',
    'farmMaterials', 'farmPlots', 'farmPlans', 'farmHarvest', 'salesProducts',
  ]),
  sales: new Set([
    'deviceWorkOrders', 'farmWorkMessages', 'farmRecords', 'salesProducts', 'salesCustomers',
    'salesOrders', 'salesShipments',
  ]),
  agronomist: new Set([
    'deviceWorkOrders', 'farmWorkMessages', 'farmWorkOrders', 'farmRecords', 'farmPlots',
    'farmPlans', 'farmHarvest', 'salesProducts',
  ]),
}

function canWriteTable(actor, table) {
  if (actor.roleCode === 'admin') return true
  if (ADMIN_ONLY_TABLES.has(table)) return false
  if (actor.roleCode === 'manager') return true
  return ROLE_WRITE_TABLES[actor.roleCode]?.has(table) || false
}

function scopeRows(table, rows, actor) {
  if (actor.roleCode === 'admin') return rows
  if (table === 'users') {
    return rows.filter((row) =>
      Number(row.id) === Number(actor.id)
      || (actor.roleCode === 'manager' && row.roleCode === 'operator' && Number(row.status) === 1),
    )
  }
  if (table === 'roles') return rows.filter((row) => row.code === actor.roleCode)
  if (table === 'rolePermissions') return rows.filter((row) => row.roleCode === actor.roleCode)
  if (table === 'loginLogs' || table === 'operationLogs') {
    return rows.filter((row) => row.username === actor.username)
  }
  if (actor.roleCode === 'manager') return rows
  if (table === 'farmWorkOrders') return rows.filter((row) => row.assignee === actor.name)
  if (table === 'farmRecords') return rows.filter((row) => row.worker === actor.name)
  if (table === 'farmWorkMessages') return rows.filter((row) => row.recipient === actor.name)
  if (table === 'deviceWorkOrders') {
    return rows.filter((row) => row.assignee === actor.name || row.reporter === actor.name)
  }
  return rows
}

function assertWriteAccess(req, res, table) {
  if (canWriteTable(req.actor, table)) return true
  res.status(403).json({ code: 403, message: `当前角色无权修改 ${table} 数据`, data: null })
  return false
}

// 返回整库快照，供前端启动加载和检测数据库外部变更。
router.get('/snapshot', async (req, res, next) => {
  try {
    const tables = Object.keys(TABLES)
    const results = await Promise.all(
      tables.map((table) => pool.query(`SELECT * FROM \`${table}\``)),
    )
    const snapshot = Object.fromEntries(tables.map((table, index) => [
      table,
      scopeRows(table, results[index][0], req.actor),
    ]))
    return res.json({ code: 200, message: 'success', data: snapshot })
  } catch (e) { next(e) }
})

// 将 JS 对象/数组字段序列化为 JSON 字符串，undefined 字段剔除
function prepRow(row) {
  const out = {}
  for (const [k, v] of Object.entries(row || {})) {
    if (v === undefined) continue
    out[k] = v !== null && typeof v === 'object' ? JSON.stringify(v) : v
  }
  return out
}

async function prepareRow(table, row) {
  const prepared = prepRow(row)
  const hashPattern = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/
  if (table === 'users' && typeof prepared.password === 'string' && !hashPattern.test(prepared.password)) {
    prepared.password = await bcrypt.hash(prepared.password, 10)
  }
  return prepared
}

function ownsRow(table, row, actor) {
  if (table === 'farmWorkOrders') return row.assignee === actor.name
  if (table === 'farmRecords') return row.worker === actor.name
  if (table === 'farmWorkMessages') return row.recipient === actor.name
  if (table === 'deviceWorkOrders') {
    return row.assignee === actor.name || row.reporter === actor.name
  }
  return false
}

const OWNED_TABLES = new Set(['farmWorkOrders', 'farmRecords', 'farmWorkMessages', 'deviceWorkOrders'])

async function mergeOwnedRows(conn, table, pk, rows, actor) {
  const [existingRows] = await conn.query(`SELECT * FROM \`${table}\` FOR UPDATE`)
  const merged = new Map(existingRows.map((row) => [String(row[pk]), row]))

  for (const row of rows) {
    const key = String(row[pk] ?? '')
    const existing = merged.get(key)
    if (existing) {
      if (!ownsRow(table, existing, actor)) continue
      if (table === 'deviceWorkOrders' && existing.assignee !== actor.name) continue

      if (table === 'farmWorkOrders') {
        if (!['已派单', '进行中', '已完成'].includes(row.status)) continue
        merged.set(key, {
          ...existing,
          status: row.status,
          updateTime: row.updateTime || existing.updateTime,
        })
        continue
      }
      if (table === 'farmWorkMessages') {
        merged.set(key, { ...existing, read: row.read ? 1 : 0 })
        continue
      }
      if (table === 'deviceWorkOrders') {
        const currentProgress = Number(existing.progress || 0)
        const nextProgress = Number(row.progress || 0)
        const validTransition =
          (existing.status === '已派单' && row.status === '处理中')
          || (existing.status === '处理中' && ['处理中', '已完成'].includes(row.status))
        if (!validTransition || nextProgress < currentProgress || nextProgress > 100) continue
        if (row.status === '已完成' && nextProgress !== 100) continue
        merged.set(key, {
          ...existing,
          progress: nextProgress,
          status: row.status,
          startTime: row.startTime || existing.startTime,
          finishTime: row.status === '已完成' ? row.finishTime : existing.finishTime,
          consumed: row.consumed,
          logs: row.logs,
        })
        continue
      }

      const prepared = await prepareRow(table, row)
      merged.set(key, { ...existing, ...prepared, [pk]: existing[pk] })
      continue
    }

    if (table === 'deviceWorkOrders'
      && row.reporter === actor.name
      && String(row.reporterId) === String(actor.id)
      && row.status === '待派单'
      && !row.assignee) {
      merged.set(key, await prepareRow(table, row))
      continue
    }

    if (table === 'farmRecords' && row.worker === actor.name && row.orderNo) {
      const [orders] = await conn.query(
        'SELECT plot, taskType, assignee FROM farmWorkOrders WHERE orderNo = ?',
        [row.orderNo],
      )
      if (orders.length && orders[0].assignee === actor.name
        && orders[0].plot === row.plot && orders[0].taskType === row.taskType) {
        merged.set(key, await prepareRow(table, row))
      }
    }

    if (table === 'farmWorkMessages'
      && row.type === '设备工单'
      && ['收到设备故障上报', '设备维修已完成'].includes(row.title)
      && row.recipient) {
      const recipientsQuery = row.title === '收到设备故障上报'
        ? 'SELECT id FROM users WHERE name = ? AND status = 1 AND roleCode IN (?, ?)'
        : 'SELECT id FROM users WHERE name = ? AND status = 1'
      const recipientParams = row.title === '收到设备故障上报'
        ? [row.recipient, 'admin', 'manager']
        : [row.recipient]
      const [recipients] = await conn.query(recipientsQuery, recipientParams)
      if (recipients.length) merged.set(key, await prepareRow(table, row))
    }
  }
  return [...merged.values()]
}

function tableDef(table) {
  return TABLES[table]
}

// 列表
router.get('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    const { _limit, _offset, _order } = req.query
    let sql = `SELECT * FROM \`${req.params.table}\``
    if (_order && SAFE_COL.test(_order)) sql += ` ORDER BY \`${_order}\` DESC`
    if (_limit) sql += ` LIMIT ${Number(_limit) || 1000}`
    if (_offset) sql += ` OFFSET ${Number(_offset) || 0}`
    const [rows] = await pool.query(sql)
    return res.json({ code: 200, message: 'success', data: scopeRows(req.params.table, rows, req.actor) })
  } catch (e) { next(e) }
})

// 单条
router.get('/:table/:id', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    const [rows] = await pool.query(`SELECT * FROM \`${req.params.table}\` WHERE \`${t.pk}\` = ?`, [req.params.id])
    const scoped = scopeRows(req.params.table, rows, req.actor)
    if (!scoped.length) return res.status(404).json({ code: 404, message: '记录不存在', data: null })
    return res.json({ code: 200, message: 'success', data: scoped[0] })
  } catch (e) { next(e) }
})

// 新增（支持单条或批量）
router.post('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    if (!assertWriteAccess(req, res, req.params.table)) return
    const body = req.body
    const rows = Array.isArray(body) ? body : [body]
    if (!rows.length) return res.status(400).json({ code: 400, message: '缺少数据', data: null })

    const prepared = await Promise.all(rows.map((row) => prepareRow(req.params.table, row)))
    const columns = [...new Set(prepared.flatMap((r) => Object.keys(r)))].filter((c) => SAFE_COL.test(c))
    if (!columns.length) return res.status(400).json({ code: 400, message: '缺少有效字段', data: null })
    const colSql = columns.map((c) => `\`${c}\``).join(', ')
    const placeholders = prepared.map((r) => `(${columns.map(() => '?').join(', ')})`).join(', ')
    const values = prepared.flatMap((r) => columns.map((c) => r[c] ?? null))
    const [result] = await pool.query(`INSERT INTO \`${req.params.table}\` (${colSql}) VALUES ${placeholders}`, values)
    return res.json({ code: 200, message: 'success', data: { affectedRows: result.affectedRows, insertId: result.insertId } })
  } catch (e) { next(e) }
})

// 更新（按主键）
router.put('/:table/:id', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    if (!assertWriteAccess(req, res, req.params.table)) return
    const data = await prepareRow(req.params.table, req.body || {})
    delete data[t.pk]
    const columns = Object.keys(data).filter((c) => SAFE_COL.test(c))
    if (!columns.length) return res.status(400).json({ code: 400, message: '缺少更新字段', data: null })
    const setSql = columns.map((c) => `\`${c}\` = ?`).join(', ')
    const values = columns.map((c) => data[c])
    values.push(req.params.id)
    const [result] = await pool.query(`UPDATE \`${req.params.table}\` SET ${setSql} WHERE \`${t.pk}\` = ?`, values)
    return res.json({ code: 200, message: 'success', data: { affectedRows: result.affectedRows } })
  } catch (e) { next(e) }
})

// 删除（按主键）
router.delete('/:table/:id', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    if (!assertWriteAccess(req, res, req.params.table)) return
    const [result] = await pool.query(`DELETE FROM \`${req.params.table}\` WHERE \`${t.pk}\` = ?`, [req.params.id])
    return res.json({ code: 200, message: 'success', data: { affectedRows: result.affectedRows } })
  } catch (e) { next(e) }
})

// 批量替换（清空后重插，用于前端整表同步）
router.put('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    if (!assertWriteAccess(req, res, req.params.table)) return
    const rows = Array.isArray(req.body) ? req.body : [req.body]
    const conn = await pool.getConnection()
    let prepared
    try {
      await conn.beginTransaction()
      prepared = req.actor.roleCode !== 'admin'
        && req.actor.roleCode !== 'manager'
        && OWNED_TABLES.has(req.params.table)
        ? await mergeOwnedRows(conn, req.params.table, t.pk, rows, req.actor)
        : await Promise.all(rows.map((row) => prepareRow(req.params.table, row)))
      const columns = [...new Set(prepared.flatMap((r) => Object.keys(r)))].filter((c) => SAFE_COL.test(c))
      await conn.query(`DELETE FROM \`${req.params.table}\``)
      if (columns.length && prepared.length) {
        const colSql = columns.map((c) => `\`${c}\``).join(', ')
        const placeholders = prepared.map((r) => `(${columns.map(() => '?').join(', ')})`).join(', ')
        const values = prepared.flatMap((r) => columns.map((c) => r[c] ?? null))
        await conn.query(`INSERT INTO \`${req.params.table}\` (${colSql}) VALUES ${placeholders}`, values)
      }
      await conn.commit()
      return res.json({ code: 200, message: 'success', data: { affectedRows: prepared.length } })
    } catch (e) {
      await conn.rollback()
      throw e
    } finally {
      conn.release()
    }
  } catch (e) { next(e) }
})

export default router
