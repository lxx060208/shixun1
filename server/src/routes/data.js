import express from 'express'
import bcrypt from 'bcryptjs'
import pool from '../config.js'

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

// 说明：实训演示阶段开放通用数据接口，便于前端直接读写各业务表。
// 如需鉴权，取消下一行注释并恢复 authRequired 中间件即可：
// import { authRequired } from '../middleware/auth.js'
// router.use(authRequired)

const SAFE_COL = /^[A-Za-z0-9_]+$/

// 返回整库快照，供前端启动加载和检测数据库外部变更。
router.get('/snapshot', async (req, res, next) => {
  try {
    const tables = Object.keys(TABLES)
    const results = await Promise.all(
      tables.map((table) => pool.query(`SELECT * FROM \`${table}\``)),
    )
    const snapshot = Object.fromEntries(
      tables.map((table, index) => [table, results[index][0]]),
    )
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
    return res.json({ code: 200, message: 'success', data: rows })
  } catch (e) { next(e) }
})

// 单条
router.get('/:table/:id', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    const [rows] = await pool.query(`SELECT * FROM \`${req.params.table}\` WHERE \`${t.pk}\` = ?`, [req.params.id])
    if (!rows.length) return res.status(404).json({ code: 404, message: '记录不存在', data: null })
    return res.json({ code: 200, message: 'success', data: rows[0] })
  } catch (e) { next(e) }
})

// 新增（支持单条或批量）
router.post('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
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
    const [result] = await pool.query(`DELETE FROM \`${req.params.table}\` WHERE \`${t.pk}\` = ?`, [req.params.id])
    return res.json({ code: 200, message: 'success', data: { affectedRows: result.affectedRows } })
  } catch (e) { next(e) }
})

// 批量替换（清空后重插，用于前端整表同步）
router.put('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    const rows = Array.isArray(req.body) ? req.body : [req.body]
    const prepared = await Promise.all(rows.map((row) => prepareRow(req.params.table, row)))
    const columns = [...new Set(prepared.flatMap((r) => Object.keys(r)))].filter((c) => SAFE_COL.test(c))
    const conn = await pool.getConnection()
    try {
      await conn.beginTransaction()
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
