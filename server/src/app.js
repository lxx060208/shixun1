// SAMP 后端入口：Express + mysql2
import express from 'express'
import cors from 'cors'
import dotenv from 'dotenv'
import path from 'path'
import { fileURLToPath } from 'url'
import { checkConnection, query, queryOne } from './db.js'
import { TABLES, getSchema, list, get, create, update, updateWhere, remove, count, decodeRow } from './tables.js'
import { login, changePassword, verifyToken, signToken, stripPassword } from './auth.js'

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') })

const app = express()
app.use(cors())
app.use(express.json({ limit: '4mb' }))

const ok = (data, message = 'ok') => ({ code: 200, message, data })
const fail = (message, code = 500) => ({ code, message, data: null })
const wrap = fn => (req, res) => Promise.resolve(fn(req, res)).catch(err => {
  console.error('[API ERROR]', req.method, req.originalUrl, err.message)
  res.status(err.status || 500).json(fail(err.message || '服务器内部错误', err.status || 500))
})

// ---------- 健康检查 ----------
app.get('/api/health', wrap(async (req, res) => {
  await checkConnection()
  res.json(ok({ status: 'up', db: process.env.DB_NAME, tables: TABLES.size, time: new Date().toISOString() }))
}))

// ---------- 登录鉴权 ----------
app.post('/api/auth/login', wrap(async (req, res) => {
  const { username, password } = req.body || {}
  const r = await login(username, password)
  if (!r.ok) return res.json({ code: 401, message: r.message, data: { needCaptcha: r.needCaptcha, locked: r.locked, attemptsLeft: r.attemptsLeft } })
  res.json(ok({ token: r.token, user: r.user }))
}))

app.get('/api/auth/me', wrap(async (req, res) => {
  const user = await verifyToken(req.headers.authorization?.replace(/^Bearer\s+/i, ''))
  if (!user) return res.json({ code: 401, message: '登录已失效，请重新登录', data: null })
  res.json(ok(user))
}))

app.post('/api/auth/change-password', wrap(async (req, res) => {
  const user = await verifyToken(req.headers.authorization?.replace(/^Bearer\s+/i, ''))
  if (!user) return res.json({ code: 401, message: '登录已失效', data: null })
  const r = await changePassword(user.id, req.body?.oldPassword, req.body?.newPassword)
  res.json(r.ok ? ok(r) : { code: 400, message: r.message, data: null })
}))

// ---------- 通用表 CRUD：/api/t/:table ----------
// 列表：GET /api/t/users?where={"status":1}&keyword=xx&keywordFields=name,username&order=id&limit=20&offset=0
app.get('/api/t/:table', wrap(async (req, res) => {
  const { table } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  let where = {}
  if (req.query.where) { try { where = JSON.parse(req.query.where) } catch { return res.status(400).json(fail('where 不是合法 JSON', 400)) } }
  const keywordFields = req.query.keywordFields ? String(req.query.keywordFields).split(',') : []
  const rows = await list(table, {
    where, keyword: req.query.keyword || '', keywordFields,
    order: req.query.order || '', limit: Number(req.query.limit || 0), offset: Number(req.query.offset || 0),
  })
  res.json(ok(rows.map(stripPassword)))
}))

// 单条：GET /api/t/users/:id
app.get('/api/t/:table/:id', wrap(async (req, res) => {
  const { table, id } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  const row = await get(table, id)
  if (!row) return res.status(404).json(fail('记录不存在', 404))
  res.json(ok(stripPassword(row)))
}))

// 新增：POST /api/t/:table
app.post('/api/t/:table', wrap(async (req, res) => {
  const { table } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  const row = await create(table, req.body || {})
  res.json(ok(stripPassword(row), '新增成功'))
}))

// 更新：PUT /api/t/:table/:id
app.put('/api/t/:table/:id', wrap(async (req, res) => {
  const { table, id } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  const row = await update(table, id, req.body || {})
  res.json(ok(stripPassword(row), '更新成功'))
}))

// 条件更新：PATCH /api/t/:table  body { data:{...}, where:{...} }
app.patch('/api/t/:table', wrap(async (req, res) => {
  const { table } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  const r = await updateWhere(table, req.body?.data || {}, req.body?.where || {})
  res.json(ok(r, '更新成功'))
}))

// 删除：DELETE /api/t/:table/:id
app.delete('/api/t/:table/:id', wrap(async (req, res) => {
  const { table, id } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  res.json(ok(await remove(table, id), '删除成功'))
}))

// 计数：GET /api/t/:table/count/one
app.get('/api/t/:table/count/one', wrap(async (req, res) => {
  const { table } = req.params
  if (!TABLES.has(table)) return res.status(404).json(fail(`未知表: ${table}`, 404))
  res.json(ok(await count(table)))
}))

// ---------- 聚合接口：仪表盘 / 大屏 ----------
app.get('/api/stats/dashboard', wrap(async (req, res) => {
  const [users, tenants, deviceRow, alarmRow, plotRow, orderRow] = await Promise.all([
    count('users'), count('tenants'),
    queryOne('SELECT COUNT(*) n, SUM(status=1) online FROM iotDevices'),
    queryOne('SELECT COUNT(*) n, SUM(status="待处置") pending FROM alarmRealtimeList'),
    queryOne('SELECT COUNT(*) n, IFNULL(SUM(area),0) area FROM farmPlots'),
    queryOne('SELECT COUNT(*) n, IFNULL(SUM(amount),0) amount FROM salesOrders'),
  ])
  const recentAlarms = await list('alarmRealtimeList', { order: 'time', limit: 6 })
  res.json(ok({
    userCount: users, tenantCount: tenants,
    deviceCount: deviceRow.n, deviceOnline: deviceRow.online || 0,
    deviceOnlineRate: deviceRow.n ? Math.round((deviceRow.online || 0) / deviceRow.n * 100) : 0,
    alarmCount: alarmRow.n, pendingAlarm: alarmRow.pending || 0,
    plotCount: plotRow.n, plotArea: plotRow.area,
    orderCount: orderRow.n, salesAmount: orderRow.amount,
    recentAlarms,
  }))
}))

app.get('/api/stats/sales', wrap(async (req, res) => {
  const [total, paid, byStatus] = await Promise.all([
    queryOne('SELECT COUNT(*) n, IFNULL(SUM(amount),0) amount FROM salesOrders'),
    queryOne('SELECT COUNT(*) n FROM salesOrders WHERE status IN ("已发货","已完成")'),
    query('SELECT status, COUNT(*) n, IFNULL(SUM(amount),0) amount FROM salesOrders GROUP BY status'),
  ])
  const topProducts = await query('SELECT product, COUNT(*) n, SUM(qty) qty, SUM(amount) amount FROM salesOrders GROUP BY product ORDER BY amount DESC LIMIT 8')
  res.json(ok({ total, paid, byStatus, topProducts }))
}))

app.get('/api/stats/alarm', wrap(async (req, res) => {
  const [summary, byLevel, byDay] = await Promise.all([
    queryOne('SELECT * FROM alarmStatisticsSummary WHERE id = 1'),
    query('SELECT level, COUNT(*) n FROM alarmRealtimeList GROUP BY level'),
    query('SELECT DATE(time) d, COUNT(*) n FROM alarmHistoryList GROUP BY DATE(time) ORDER BY d DESC LIMIT 14'),
  ])
  res.json(ok({ summary, byLevel, byDay }))
}))

// ---------- 表结构自描述（便于前端适配层做类型归一） ----------
app.get('/api/meta/tables', wrap(async (req, res) => {
  const out = {}
  for (const t of TABLES) {
    const info = await getSchema(t)
    out[t] = { pk: info.pk, autoInc: info.autoInc, fields: info.fields, jsonFields: info.jsonFields }
  }
  res.json(ok(out))
}))

// ---------- 启动 ----------
const PORT = Number(process.env.PORT || 3001)
app.listen(PORT, async () => {
  console.log(`SAMP API 已启动: http://localhost:${PORT}`)
  try {
    await checkConnection()
    console.log(`MySQL 连接成功: ${process.env.DB_HOST}:${process.env.DB_PORT}/${process.env.DB_NAME}`)
  } catch (e) {
    console.error('MySQL 连接失败:', e.message)
  }
})
