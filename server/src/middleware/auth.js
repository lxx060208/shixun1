import jwt from 'jsonwebtoken'
import { JWT_SECRET } from '../config.js'

// JWT 鉴权中间件：校验 Authorization: Bearer <token>
export function authRequired(req, res, next) {
  const header = req.headers.authorization || ''
  const token = header.startsWith('Bearer ') ? header.slice(7) : ''
  if (!token) {
    return res.status(401).json({ code: 401, message: '未登录或登录已过期', data: null })
  }
  try {
    req.user = jwt.verify(token, JWT_SECRET)
    next()
  } catch {
    return res.status(401).json({ code: 401, message: '登录已过期，请重新登录', data: null })
  }
}
