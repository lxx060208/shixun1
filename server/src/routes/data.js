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
    'iotDevices', 'controlDeviceGroups', 'deviceWorkOrders', 'farmWorkOrders', 'farmRecords', 'farmWorkMessages',
    'farmMaterials', 'farmPlots', 'farmPlans', 'farmHarvest', 'salesProducts',
  ]),
  sales: new Set([
    'deviceWorkOrders', 'farmWorkMessages', 'farmRecords', 'salesProducts', 'salesCustomers',
    'salesOrders', 'salesShipments',
  ]),
  agronomist: new Set([
    'deviceWorkOrders', 'farmWorkMessages', 'farmWorkOrders', 'farmRecords', 'farmPlots',
    'farmPlans', 'farmHarvest', 'salesProducts',
    'knowledgeCategories', 'knowledgeExperts', 'knowledgeArticles',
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

// 从 MySQL 读出数据后做统一类型修正：
//   1) LONGTEXT CHECK(json_valid) 的 JSON string → object/array
//   2) TINYINT(1) 的 0/1 → boolean（status/enabled/locked/mustChangePassword 等）
//   3) DECIMAL 的 string → number（stock/price/consumed 等）
//   4) 'true'/'false' 字符串 → boolean
// 只给"真正语义上是布尔"的列做 0/1 → boolean 转换
// 注意：status 列（启用/停用、成功/失败）在前端全按 === 1 数字比较，不能转！
const BOOL_COLUMNS = new Set([
  'enabled',          // 开关（alarmRules/linkageStrategies/sceneTemplates）
  'locked',           // 是否上锁（controlGroups）
  'mustChangePassword', // 是否需要改密（users）
  'active',           // 是否激活
  'online',           // 是否在线（iotDevices/devices）
  'confirmRequired',  // 是否需确认
  'read',             // 是否已读
])
const DECIMAL_COLUMN_NAMES = /(price|stock|amount|total|consumed|remaining|quantity|qty|threshold|power|area|progress|paid|received)/i

function tryParseJsonString(v) {
  if (typeof v !== 'string') return v
  const trimmed = v.trim()
  if (!trimmed || (trimmed[0] !== '{' && trimmed[0] !== '[')) return v
  try {
    const parsed = JSON.parse(trimmed)
    if (typeof parsed === 'object') return parsed
    return v
  } catch { return v }
}

function normalizeRow(row) {
  if (!row || typeof row !== 'object') return row
  const out = {}
  for (const [k, v] of Object.entries(row)) {
    // 递归处理嵌套对象（JSON.parse 出来的）
    let val = v
    val = tryParseJsonString(val)
    if (val && typeof val === 'object' && !Array.isArray(val)) {
      // 如果是 JSON.parse 出来的对象，里面可能还有 JSON string
      val = normalizeRow(val)
    }
    // JSON string 里嵌套的数组元素也可能是 JSON string
    if (Array.isArray(val)) {
      val = val.map((item) => tryParseJsonString(item))
    }
    // TINYINT → boolean（但要排除用户 id 这种真正的数字列）
    if (typeof val === 'number' && Number.isInteger(val) && (val === 0 || val === 1)) {
      if (BOOL_COLUMNS.has(k) || (k.startsWith('is') && k.length > 2)) {
        val = !!val
      }
    }
    // DECIMAL string → number
    if (typeof val === 'string' && DECIMAL_COLUMN_NAMES.test(k)) {
      const num = Number(val)
      if (!Number.isNaN(num)) val = num
    }
    // 'true'/'false' string → boolean
    if (typeof val === 'string' && (val === 'true' || val === 'false')) {
      val = val === 'true'
    }
    out[k] = val
  }
  return out
}

function normalizeRows(rows) {
  return rows.map(normalizeRow)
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
      normalizeRows(scopeRows(table, results[index][0], req.actor)),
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

const nullableDateColumnsCache = new Map()

async function getNullableDateColumns(table) {
  let columns = nullableDateColumnsCache.get(table)
  if (!columns) {
    columns = pool.query(
      `SELECT COLUMN_NAME
       FROM INFORMATION_SCHEMA.COLUMNS
       WHERE TABLE_SCHEMA = DATABASE()
         AND TABLE_NAME = ?
         AND DATA_TYPE IN ('date', 'datetime', 'timestamp')
         AND IS_NULLABLE = 'YES'`,
      [table],
    ).then(([rows]) => new Set(rows.map((row) => row.COLUMN_NAME)))
    nullableDateColumnsCache.set(table, columns)
  }
  try {
    return await columns
  } catch (error) {
    nullableDateColumnsCache.delete(table)
    throw error
  }
}

// 各表 NOT NULL 列的兜底默认值，防止前端漏传导致 MySQL 拒绝写入
const TABLE_DEFAULTS = {
  users: { failedAttempts: 0, mustChangePassword: 0, status: 1 },
  linkageStrategies: { enabled: 1 },
  sceneTemplates: { enabled: 0 },
  alarmRules: { enabled: 1 },
}

async function prepareRow(table, row) {
  const prepared = prepRow(row)
  // 先补默认值，再走 bcrypt / nullableDate 等后处理
  const defaults = TABLE_DEFAULTS[table]
  if (defaults) {
    for (const [col, def] of Object.entries(defaults)) {
      if (prepared[col] === undefined || prepared[col] === null || prepared[col] === '') {
        prepared[col] = def
      }
    }
  }
  const nullableDateColumns = await getNullableDateColumns(table)
  // 破折号 '-' / '—' / '--' / 'N/A' 是前端常用的"无数据"占位符，DATETIME 列不接受，转 NULL
  const PLACEHOLDER = new Set(['', '-', '—', '--', 'N/A', 'n/a', 'null', 'Null'])
  for (const column of nullableDateColumns) {
    const val = prepared[column]
    if (val === null || val === undefined) continue
    if (typeof val === 'string' && PLACEHOLDER.has(val.trim())) prepared[column] = null
  }
  const hashPattern = /^\$2[aby]\$\d{2}\$[./A-Za-z0-9]{53}$/
  if (table === 'users' && typeof prepared.password === 'string' && !hashPattern.test(prepared.password)) {
    prepared.password = await bcrypt.hash(prepared.password, 10)
  }
  return prepared
}

function ownsRow(table, row, actor, ownedPlanIds = new Set()) {
  if (table === 'farmWorkOrders') return row.assignee === actor.name
  if (table === 'farmPlans') return ownedPlanIds.has(String(row.id))
  if (table === 'farmRecords') return row.worker === actor.name
  if (table === 'farmWorkMessages') return row.recipient === actor.name
  if (table === 'deviceWorkOrders') {
    return row.assignee === actor.name || row.reporter === actor.name
  }
  if (table === 'farmMaterials' || table === 'controlDeviceGroups') return actor.roleCode === 'operator'
  return false
}

const OWNED_TABLES = new Set([
  'farmWorkOrders',
  'farmPlans',
  'farmRecords',
  'farmWorkMessages',
  'deviceWorkOrders',
  'farmMaterials',
  'controlDeviceGroups',
])

function parseJsonArray(value) {
  if (Array.isArray(value)) return value
  if (typeof value !== 'string') return []
  try {
    const parsed = JSON.parse(value)
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

function isValidCompletedToolReturn(existing, incoming) {
  const oldItems = parseJsonArray(existing.consumed)
  const nextItems = parseJsonArray(incoming.consumed)
  const oldLogs = parseJsonArray(existing.logs)
  const nextLogs = parseJsonArray(incoming.logs)
  if (!oldItems.length || oldItems.length !== nextItems.length) return false

  let hasNewReturn = false
  for (let index = 0; index < oldItems.length; index += 1) {
    const before = oldItems[index]
    const after = nextItems[index]
    const keys = new Set([...Object.keys(before), ...Object.keys(after)])
    for (const key of keys) {
      if (key === 'returned' || key === 'returnTime') continue
      if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) return false
    }

    const beforeReturned = Number(before.returned) || 0
    const afterReturned = Number(after.returned) || 0
    const quantity = Number(before.quantity) || 0
    if (afterReturned < beforeReturned || afterReturned > quantity) return false
    if (afterReturned > beforeReturned) {
      if (!after.returnTime) return false
      hasNewReturn = true
    } else if (after.returnTime !== before.returnTime) {
      return false
    }
  }

  if (!hasNewReturn || nextLogs.length <= oldLogs.length) return false
  if (!oldLogs.every((log, index) => JSON.stringify(log) === JSON.stringify(nextLogs[index]))) return false
  return nextLogs.slice(oldLogs.length).every((log) => log.action === '工具归还')
}

async function mergeOwnedRows(conn, table, pk, rows, actor) {
  const [existingRows] = await conn.query(`SELECT * FROM \`${table}\` FOR UPDATE`)
  const merged = new Map(existingRows.map((row) => [String(row[pk]), row]))
  let ownedPlanIds = new Set()
  if (table === 'farmPlans' && actor.roleCode === 'operator') {
    const [orders] = await conn.query(
      'SELECT planId FROM farmWorkOrders WHERE assignee = ? AND planId IS NOT NULL',
      [actor.name],
    )
    ownedPlanIds = new Set(orders.map((order) => String(order.planId)))
  }

  for (const row of rows) {
    const key = String(row[pk] ?? '')
    const existing = merged.get(key)
    if (existing) {
      if (!ownsRow(table, existing, actor, ownedPlanIds)) continue
      if (table === 'deviceWorkOrders' && existing.assignee !== actor.name) continue

      if (table === 'farmPlans') {
        if (row.status !== row.workOrderStatus) continue
        const validTransition =
          existing.workOrderStatus === row.workOrderStatus
          || (['已派单', null, ''].includes(existing.workOrderStatus) && row.workOrderStatus === '进行中')
          || (existing.workOrderStatus === '进行中' && row.workOrderStatus === '已完成')
        if (!validTransition) continue
        merged.set(key, {
          ...existing,
          status: row.status,
          workOrderStatus: row.workOrderStatus,
          updateTime: String(row.updateTime || '') > String(existing.updateTime || '')
            ? row.updateTime
            : existing.updateTime,
        })
        continue
      }

      if (table === 'farmWorkOrders') {
        const validTransition =
          existing.status === row.status
          || (existing.status === '已派单' && row.status === '进行中')
          || (existing.status === '进行中' && row.status === '已完成')
        if (!validTransition) continue
        merged.set(key, {
          ...existing,
          status: row.status,
          updateTime: String(row.updateTime || '') > String(existing.updateTime || '')
            ? row.updateTime
            : existing.updateTime,
        })
        continue
      }
      if (table === 'farmWorkMessages') {
        merged.set(key, { ...existing, read: row.read ? 1 : 0 })
        continue
      }
      if (table === 'farmMaterials') {
        const currentUpdate = String(existing.updateTime || '')
        const nextUpdate = String(row.updateTime || '')
        if (nextUpdate >= currentUpdate) {
          merged.set(key, {
            ...existing,
            stock: row.stock,
            updateTime: row.updateTime || existing.updateTime,
          })
        }
        continue
      }
      if (table === 'controlDeviceGroups') {
        const currentDevices = parseJsonArray(existing.devices)
        const nextDevices = parseJsonArray(row.devices)
        const nextById = new Map(nextDevices.map((device) => [String(device.id), device]))
        const devices = currentDevices.map((device) => {
          const next = nextById.get(String(device.id))
          if (!next) return device
          return {
            ...device,
            status: next.status,
            alarm: next.alarm,
          }
        })
        merged.set(key, { ...existing, devices })
        continue
      }
      if (table === 'deviceWorkOrders') {
        const currentProgress = Number(existing.progress || 0)
        const nextProgress = Number(row.progress || 0)
        const validTransition =
          (existing.status === '已派单' && row.status === '处理中')
          || (existing.status === '处理中' && ['处理中', '已完成'].includes(row.status))
        const returnAfterCompletion =
          existing.status === '已完成'
          && row.status === '已完成'
          && nextProgress === currentProgress
          && currentProgress === 100
          && isValidCompletedToolReturn(existing, row)
        if ((!validTransition && !returnAfterCompletion) || nextProgress < currentProgress || nextProgress > 100) continue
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
        'SELECT plot, taskType, assignee, status FROM farmWorkOrders WHERE orderNo = ?',
        [row.orderNo],
      )
      if (orders.length && orders[0].assignee === actor.name
        && orders[0].status === '进行中'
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

const ORDER_STATUS_TRANSITIONS = {
  '待支付': new Set(['待支付', '待发货']),
  '待发货': new Set(['待发货', '已发货']),
  '已发货': new Set(['已发货', '待确认收货']),
  '待确认收货': new Set(['待确认收货', '已完成']),
  '已完成': new Set(['已完成']),
}

async function validateSalesOrders(conn, rows, actor) {
  const [existingOrders] = await conn.query(
    'SELECT id, orderNo, status FROM salesOrders FOR UPDATE',
  )
  const incomingById = new Map(rows.map((row) => [String(row.id), row]))
  for (const order of existingOrders) {
    const incoming = incomingById.get(String(order.id))
    if (!incoming) {
      if (order.status !== '待支付') return '已确认收款或已发货订单不能删除'
      const [shipments] = await conn.query(
        'SELECT id FROM salesShipments WHERE orderId = ? OR orderNo = ? LIMIT 1 FOR UPDATE',
        [order.id, order.orderNo],
      )
      if (shipments.length) return '已有发货记录的订单不能删除'
      continue
    }

    if (incoming.status === order.status) continue
    if (!ORDER_STATUS_TRANSITIONS[order.status]?.has(incoming.status)) {
      return `订单状态不允许从「${order.status}」变更为「${incoming.status}」`
    }
    if (incoming.status === '待发货'
      && (!incoming.payTime || !incoming.paymentMethod || !incoming.paymentReference
        || !incoming.paidBy || incoming.paymentConfirmedBy !== actor.name)) {
      return '确认收款必须记录收款时间、方式、凭证和核实人'
    }
    if (incoming.status === '已发货'
      && (!incoming.shipTime || !incoming.logisticsCompany || !incoming.logisticsNo)) {
      return '发货必须登记发货时间、物流公司和运单号'
    }
    if (incoming.status === '待确认收货'
      && (!incoming.arrivalTime || incoming.arrivalMarkedBy !== actor.name)) {
      return '登记到货必须记录到货时间和核实人'
    }
    if (incoming.status === '已完成'
      && (!incoming.finishTime || !incoming.receivedBy || incoming.receiptConfirmedBy !== actor.name)) {
      return '确认收货必须记录完成时间、实际收货人和确认人'
    }
  }

  const existingIds = new Set(existingOrders.map((order) => String(order.id)))
  for (const row of rows) {
    if (existingIds.has(String(row.id))) continue
    if (row.status !== '待支付' || row.payTime || row.paymentConfirmedBy
      || row.shipTime || row.finishTime) {
      return '新订单必须从待支付状态创建'
    }
  }
  return null
}

async function validateSalesShipments(conn, rows, actor) {
  const [existingShipments] = await conn.query(
    'SELECT id, orderId, orderNo, status FROM salesShipments FOR UPDATE',
  )
  const incomingById = new Map(rows.map((row) => [String(row.id), row]))
  const existingIds = new Set(existingShipments.map((shipment) => String(shipment.id)))
  for (const shipment of existingShipments) {
    const incoming = incomingById.get(String(shipment.id))
    if (!incoming) return '发货记录属于订单审计信息，不能删除'
    if (incoming.status === shipment.status) continue
    if (shipment.status === '运输中' && incoming.status === '已到货') {
      if (!incoming.arrivalTime || incoming.arrivalMarkedBy !== actor.name) {
        return '登记到货必须记录到货时间和核实人'
      }
      const [orders] = await conn.query(
        'SELECT status FROM salesOrders WHERE id = ? OR orderNo = ? LIMIT 1',
        [shipment.orderId, shipment.orderNo],
      )
      if (!orders.length || orders[0].status !== '待确认收货') {
        return '订单必须同步进入待确认收货状态'
      }
      continue
    }
    if (shipment.status === '已到货' && incoming.status === '已签收') {
      const [orders] = await conn.query(
        'SELECT status FROM salesOrders WHERE id = ? OR orderNo = ? LIMIT 1',
        [shipment.orderId, shipment.orderNo],
      )
      if (!orders.length || orders[0].status !== '已完成') {
        return '确认客户收货后才能将物流状态更新为已签收'
      }
      continue
    }
    return `物流状态不允许从「${shipment.status}」变更为「${incoming.status}」`
  }

  for (const shipment of rows) {
    if (existingIds.has(String(shipment.id))) continue
    if (shipment.status !== '运输中') return '新发货记录必须从运输中状态创建'
    const [orders] = await conn.query(
      'SELECT status FROM salesOrders WHERE id = ? OR orderNo = ? LIMIT 1',
      [shipment.orderId, shipment.orderNo],
    )
    if (!orders.length || orders[0].status !== '已发货') {
      return '只有已登记发货的订单才能创建发货记录'
    }
  }
  return null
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
    return res.json({ code: 200, message: 'success', data: normalizeRows(scopeRows(req.params.table, rows, req.actor)) })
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
    return res.json({ code: 200, message: 'success', data: normalizeRow(scoped[0]) })
  } catch (e) { next(e) }
})

// 新增（支持单条或批量）
router.post('/:table', async (req, res, next) => {
  try {
    const t = tableDef(req.params.table)
    if (!t) return res.status(404).json({ code: 404, message: '未知数据表', data: null })
    if (!assertWriteAccess(req, res, req.params.table)) return
    if (['salesOrders', 'salesShipments'].includes(req.params.table)) {
      return res.status(405).json({ code: 405, message: '订单与发货记录必须通过订单流程操作', data: null })
    }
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
    if (['salesOrders', 'salesShipments'].includes(req.params.table)) {
      return res.status(405).json({ code: 405, message: '订单与发货记录必须通过订单流程操作', data: null })
    }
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
    if (req.params.table === 'salesShipments') {
      return res.status(405).json({ code: 405, message: '发货记录属于订单审计信息，不能删除', data: null })
    }
    if (req.params.table === 'salesOrders') {
      const conn = await pool.getConnection()
      try {
        await conn.beginTransaction()
        const [orders] = await conn.query(
          'SELECT id, orderNo, status FROM salesOrders WHERE id = ? FOR UPDATE',
          [req.params.id],
        )
        if (!orders.length) {
          await conn.rollback()
          return res.status(404).json({ code: 404, message: '订单不存在', data: null })
        }
        if (orders[0].status !== '待支付') {
          await conn.rollback()
          return res.status(409).json({ code: 409, message: '仅待支付订单可以删除', data: null })
        }
        const [shipments] = await conn.query(
          'SELECT id FROM salesShipments WHERE orderId = ? OR orderNo = ? LIMIT 1 FOR UPDATE',
          [orders[0].id, orders[0].orderNo],
        )
        if (shipments.length) {
          await conn.rollback()
          return res.status(409).json({ code: 409, message: '该订单已有发货记录，不能删除', data: null })
        }
        const [result] = await conn.query('DELETE FROM salesOrders WHERE id = ?', [req.params.id])
        await conn.commit()
        return res.json({ code: 200, message: 'success', data: { affectedRows: result.affectedRows } })
      } catch (e) {
        await conn.rollback()
        throw e
      } finally {
        conn.release()
      }
    }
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
      if (req.params.table === 'salesOrders') {
        const validationError = await validateSalesOrders(conn, rows, req.actor)
        if (validationError) {
          await conn.rollback()
          return res.status(409).json({ code: 409, message: validationError, data: null })
        }
      } else if (req.params.table === 'salesShipments') {
        const validationError = await validateSalesShipments(conn, rows, req.actor)
        if (validationError) {
          await conn.rollback()
          return res.status(409).json({ code: 409, message: validationError, data: null })
        }
      }
      const mergedRows = req.actor.roleCode !== 'admin'
        && req.actor.roleCode !== 'manager'
        && OWNED_TABLES.has(req.params.table)
        && (req.params.table !== 'farmPlans' || req.actor.roleCode === 'operator')
        ? await mergeOwnedRows(conn, req.params.table, t.pk, rows, req.actor)
        : rows
      prepared = await Promise.all(mergedRows.map((row) => prepareRow(req.params.table, row)))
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
