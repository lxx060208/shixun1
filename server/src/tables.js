// 通用表格 REST 引擎：把 41 张 MySQL 表映射为 /api/t/:table 的 CRUD
// 表名白名单 + 字段白名单（从 information_schema 读取）+ 参数化查询，杜绝注入
import { query, queryOne, execute } from './db.js'

// 41 张表白名单，与 schema.sql 一一对应
export const TABLES = new Set([
  'users','roles','tenants','rolePermissions','notifications','loginLogs','operationLogs',
  'iotDevices','controlDeviceGroups','linkageStrategies','sceneTemplates','controlGroups',
  'fertilizerFormulas','fertilizerMachines','controlLogs',
  'parkSummaries','gisParks','utilityByPark','alarmStatisticsSummary','realtimeMetrics',
  'alarmRules','alarmRealtimeList','alarmHistoryList',
  'farmPlots','farmers','farmPlans','farmWorkOrders','farmRecords','farmWorkMessages',
  'farmMaterials','farmPurchases','farmHarvest','deviceWorkOrders',
  'salesProducts','salesCustomers','salesOrders','salesShipments',
  'knowledgeCategories','knowledgeExperts','knowledgeArticles','pestLibrary',
])

// 需要 JSON 解析/序列化的列（按列名全局判断；同一列名在表里语义一致）
const JSON_COLS = new Set([
  'permissionKeys','devices','conditions','plots','greenhouses','sensors','notify',
  'air','soil','water','consumed','images','tags','plan','tracking','logs',
])

const schemaCache = new Map()

/** 读取表结构（字段、主键、自增）并缓存 */
export async function getSchema(table) {
  if (schemaCache.has(table)) return schemaCache.get(table)
  const cols = await query(
    `SELECT COLUMN_NAME AS name, DATA_TYPE AS dataType, COLUMN_KEY AS colKey,
            EXTRA AS extra, COLUMN_DEFAULT AS colDefault, IS_NULLABLE AS nullable
       FROM information_schema.COLUMNS
      WHERE TABLE_SCHEMA = DATABASE() AND TABLE_NAME = ? ORDER BY ORDINAL_POSITION`,
    [table],
  )
  if (!cols.length) throw Object.assign(new Error(`表不存在: ${table}`), { status: 404 })
  const fields = cols.map(c => c.name)
  const pk = cols.find(c => c.colKey === 'PRY')?.name
    || cols.find(c => c.colKey === 'PRI')?.name
    || cols.find(c => c.extra?.includes('auto_increment'))?.name
    || fields[0]
  const autoInc = cols.some(c => c.extra?.includes('auto_increment') && c.name === pk)
  const jsonFields = cols.filter(c => c.dataType === 'json').map(c => c.name)
  const info = { table, fields, pk, autoInc, jsonFields, cols }
  schemaCache.set(table, info)
  return info
}

/** 把 MySQL 行里的 JSON 字符串解析为 JS 值 */
export function decodeRow(row, table) {
  if (!row) return row
  const out = { ...row }
  const js = JSON_COLS
  for (const [k, v] of Object.entries(out)) {
    if ((js.has(k)) && typeof v === 'string') {
      try { out[k] = JSON.parse(v) } catch { /* 保留原字符串 */ }
    }
  }
  return out
}

/** 过滤并转换写入字段 */
function prepareData(info, data) {
  const out = {}
  for (const f of info.fields) {
    if (!(f in data)) continue
    let v = data[f]
    if (v === undefined) continue
    if (info.jsonFields.includes(f) && v !== null && typeof v !== 'string') {
      v = JSON.stringify(v)
    }
    if (v === '' && info.jsonFields.includes(f)) v = null
    out[f] = v
  }
  return out
}

/** 列表查询：支持 where 等值条件、keyword 模糊、order、分页 */
export async function list(table, { where = {}, keyword = '', keywordFields = [], order = '', limit = 0, offset = 0 } = {}) {
  const info = await getSchema(table)
  const clauses = []
  const params = []
  for (const [k, v] of Object.entries(where)) {
    if (!info.fields.includes(k)) continue
    if (v === null || v === undefined || v === '') continue
    clauses.push(`\`${k}\` = ?`)
    params.push(v)
  }
  if (keyword && keywordFields.length) {
    const kws = keywordFields.filter(f => info.fields.includes(f))
    if (kws.length) {
      clauses.push('(' + kws.map(f => `\`${f}\` LIKE ?`).join(' OR ') + ')')
      const kw = `%${keyword}%`
      kws.forEach(() => params.push(kw))
    }
  }
  let sql = `SELECT * FROM \`${table}\``
  if (clauses.length) sql += ' WHERE ' + clauses.join(' AND ')
  const orderField = order && info.fields.includes(order) ? order : info.pk
  sql += ` ORDER BY \`${orderField}\``
  if (limit > 0) { sql += ' LIMIT ? OFFSET ?'; params.push(Number(limit), Number(offset)) }
  const rows = await query(sql, params)
  return rows.map(r => decodeRow(r, table))
}

/** 按主键取一条 */
export async function get(table, id) {
  const info = await getSchema(table)
  const row = await queryOne(`SELECT * FROM \`${table}\` WHERE \`${info.pk}\` = ?`, [id])
  return decodeRow(row, table)
}

/** 新增，返回新记录 */
export async function create(table, data) {
  const info = await getSchema(table)
  const clean = prepareData(info, data)
  const fields = Object.keys(clean)
  if (!fields.length) throw Object.assign(new Error('无有效字段'), { status: 400 })
  const cols = fields.map(f => `\`${f}\``).join(',')
  const marks = fields.map(() => '?').join(',')
  const result = await execute(`INSERT INTO \`${table}\` (${cols}) VALUES (${marks})`, fields.map(f => clean[f]))
  const newId = info.autoInc ? result.insertId : clean[info.pk]
  return get(table, newId)
}

/** 更新（按主键） */
export async function update(table, id, data) {
  const info = await getSchema(table)
  const clean = prepareData(info, data)
  delete clean[info.pk]
  const fields = Object.keys(clean)
  if (!fields.length) return get(table, id)
  const sets = fields.map(f => `\`${f}\` = ?`).join(',')
  await execute(`UPDATE \`${table}\` SET ${sets} WHERE \`${info.pk}\` = ?`, [...fields.map(f => clean[f]), id])
  return get(table, id)
}

/** 按条件更新（用于批量状态流转） */
export async function updateWhere(table, data, where) {
  const info = await getSchema(table)
  const clean = prepareData(info, data)
  const sets = Object.keys(clean).map(f => `\`${f}\` = ?`).join(',')
  const clauses = []
  const params = [...Object.keys(clean).map(f => clean[f])]
  for (const [k, v] of Object.entries(where)) {
    if (!info.fields.includes(k)) continue
    clauses.push(`\`${k}\` = ?`); params.push(v)
  }
  if (!sets || !clauses.length) throw Object.assign(new Error('更新条件无效'), { status: 400 })
  const result = await execute(`UPDATE \`${table}\` SET ${sets} WHERE ${clauses.join(' AND ')}`, params)
  return { affectedRows: result.affectedRows }
}

/** 删除（按主键） */
export async function remove(table, id) {
  const info = await getSchema(table)
  const result = await execute(`DELETE FROM \`${table}\` WHERE \`${info.pk}\` = ?`, [id])
  return { affectedRows: result.affectedRows }
}

/** 统计行数 */
export async function count(table, where = {}) {
  const info = await getSchema(table)
  const clauses = []; const params = []
  for (const [k, v] of Object.entries(where)) {
    if (!info.fields.includes(k) || v === null || v === undefined || v === '') continue
    clauses.push(`\`${k}\` = ?`); params.push(v)
  }
  const sql = `SELECT COUNT(*) AS n FROM \`${table}\`` + (clauses.length ? ' WHERE ' + clauses.join(' AND ') : '')
  const row = await queryOne(sql, params)
  return row.n
}
