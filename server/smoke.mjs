// 冒烟测试：验证关键 REST 接口可读写真实 MySQL 数据
import dotenv from 'dotenv'
dotenv.config()
const base = `http://localhost:${process.env.PORT || 3001}`
const pwd = process.env.SEED_PASSWORD || '123456'
let token = ''

async function call(path, options = {}) {
  const headers = { 'Content-Type': 'application/json', ...(options.headers || {}) }
  if (token) headers.Authorization = `Bearer ${token}`
  const r = await fetch(base + path, { ...options, headers })
  return r.json()
}

// 登录
const login = await call('/api/auth/login', { method: 'POST', body: JSON.stringify({ username: 'admin', password: pwd }) })
token = login.data?.token || ''
console.log('1) 登录:', login.code, login.data?.user?.name, token ? 'OK' : 'FAIL')

// 各业务表读取
for (const t of ['users','roles','tenants','iotDevices','farmPlots','farmWorkOrders','salesOrders','knowledgeArticles','alarmRealtimeList','pestLibrary']) {
  const r = await call(`/api/t/${t}?limit=3`)
  console.log(`2) ${t}:`, r.code, Array.isArray(r.data) ? `${r.data.length}行` : '非数组')
}

// 新增 + 更新 + 删除（用一张测试记录，最后清理）
const created = await call('/api/t/knowledgeCategories', { method: 'POST', body: JSON.stringify({ id: 'TEST99', name: '接口联调测试', description: '临时' }) })
console.log('3) 新增:', created.code, created.data?.id)
if (created.data?.id) {
  const upd = await call('/api/t/knowledgeCategories/TEST99', { method: 'PUT', body: JSON.stringify({ name: '接口联调测试-已改' }) })
  console.log('4) 更新:', upd.code, upd.data?.name)
  const del = await call('/api/t/knowledgeCategories/TEST99', { method: 'DELETE' })
  console.log('5) 删除:', del.code, del.data?.affectedRows)
}

// 仪表盘统计
const dash = await call('/api/stats/dashboard')
console.log('6) 仪表盘:', dash.code, '用户', dash.data?.userCount, '订单额', dash.data?.salesAmount)
