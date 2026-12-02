// 端到端验证：模拟前端从登录到取数的完整链路（走 request.js 同款逻辑）
import dotenv from 'dotenv'
dotenv.config()
const API = `http://localhost:${process.env.PORT || 3001}/api`
const pwd = process.env.SEED_PASSWORD || '123456'
let token = ''

// 模拟 request.js：解包 {code,message,data}
async function req(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  const r = await fetch(API + path, { ...options, headers })
  const body = await r.json()
  if (body.code === 200 || body.code === 0) return body.data
  throw new Error(body.message || '请求失败')
}

console.log('=== 1. 登录（等价 loginApi） ===')
const loginData = await req('/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: pwd }) })
token = loginData.token
console.log('登录用户:', loginData.user.name, '角色:', loginData.user.roleCode, '令牌:', token.slice(0, 24) + '...')

console.log('=== 2. 会话校验（等价 getUserInfoApi + 权限） ===')
const me = await req('/auth/me')
console.log('当前用户:', me.username, '权限点数:', me.permissions.length)

console.log('=== 3. 业务数据（等价各 get*Api） ===')
const checks = [
  ['用户管理 getUserListApi', '/t/users'],
  ['地块档案 getFarmPlotsApi', '/t/farmPlots'],
  ['订单管理 getOrdersApi', '/t/salesOrders'],
  ['实时告警 getAlarmRealtimeApi', '/t/alarmRealtimeList'],
  ['知识文章 getKnowledgeArticlesApi', '/t/knowledgeArticles'],
  ['病虫害库 getPestsApi', '/t/pestLibrary'],
  ['IoT设备 getDevicesApi', '/t/iotDevices'],
]
for (const [label, path] of checks) {
  const rows = await req(path)
  console.log(`${label}: ${rows.length} 条，首条=`, JSON.stringify(rows[0]).slice(0, 90))
}

console.log('=== 4. 仪表盘聚合（等价 getDashboardApi） ===')
const dash = await req('/stats/dashboard')
console.log('用户数:', dash.userCount, '订单数:', dash.orderCount, '销售额:', dash.salesAmount, '地块面积:', dash.plotArea)

console.log('\n✅ 端到端验证通过：前端可经 REST 读取 MySQL(samp) 真实数据')
