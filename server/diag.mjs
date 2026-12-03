// 诊断脚本：从 .env 读取配置，完整模拟前端现在的请求链路
import dotenv from 'dotenv'
dotenv.config()
const base = `http://localhost:${process.env.PORT || 3001}`
const pwd = process.env.DB_PASSWORD || '123456'

async function call(path, options = {}) {
  try {
    const r = await fetch(base + path, options)
    const j = await r.json()
    return { http: r.status, ...j }
  } catch (e) {
    return { http: 0, code: -1, message: e.message }
  }
}

console.log('=== 1. 健康检查 ===')
const h = await call('/api/health')
console.log('health:', h.http, h.code, h.message, h.data)

console.log('\n=== 2. 登录 ===')
const login = await call('/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: pwd }),
})
console.log('login:', login.http, login.code, login.message, 'hasToken:', !!login.data?.token)
const token = login.data?.token
const H = token ? { Authorization: `Bearer ${token}` } : {}

if (token) {
  console.log('\n=== 3. 当前登录信息 /auth/me ===')
  const me = await call('/api/auth/me', { headers: H })
  console.log('me:', me.http, me.code, me.message, 'user:', me.data?.username, 'perms:', me.data?.permissions?.length)

  console.log('\n=== 4. 前端实际调用的接口路径探测 ===')
  const paths = [
    '/api/data/users?limit=2',
    '/api/data/snapshot',
    '/api/data/farmPlots?limit=2',
    '/api/data/alarmRealtimeList?limit=2',
    '/api/t/users?limit=2',
    '/api/stats/dashboard',
  ]
  for (const p of paths) {
    const r = await call(p, { headers: H })
    const d = r.data
    const brief = Array.isArray(d) ? `array(${d.length})` : (d && typeof d === 'object' ? JSON.stringify(d).slice(0, 80) : String(d))
    console.log(`${p.padEnd(42)} http=${r.http} code=${r.code} ${r.message || ''} data=${brief}`)
  }
}
