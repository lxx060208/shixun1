// 本地验证脚本：从 .env 读取密码，避免明文出现在命令中
import dotenv from 'dotenv'
dotenv.config()
const base = `http://localhost:${process.env.PORT || 3001}`
const pwd = process.env.SEED_PASSWORD || '123456'

async function call(path, options = {}) {
  const r = await fetch(base + path, options)
  return r.json()
}

const health = await call('/api/health')
console.log('health:', health.code, health.data?.db, health.data?.tables)

const login = await call('/api/auth/login', {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ username: 'admin', password: pwd }),
})
console.log('login:', login.code, login.message, 'hasToken:', !!login.data?.token, 'user:', login.data?.user?.name)
if (login.data?.token) {
  const me = await call('/api/auth/me', { headers: { Authorization: `Bearer ${login.data.token}` } })
  console.log('me:', me.code, me.data?.username, 'permissions:', me.data?.permissions?.length)

  const users = await call('/api/t/users?limit=2', { headers: { Authorization: `Bearer ${login.data.token}` } })
  console.log('users list:', users.code, 'count:', users.data?.length, 'hasPasswordField:', users.data?.[0] && 'password' in users.data[0])
}
