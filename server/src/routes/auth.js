import express from 'express'
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import pool, { JWT_SECRET, JWT_EXPIRES_IN } from '../config.js'
import { authRequired } from '../middleware/auth.js'

const router = express.Router()

const MAX_LOGIN_ATTEMPTS = 5
const LOCK_MINUTES = 10

// 去除敏感字段
const stripPassword = (u) => {
  if (!u) return null
  const { password, failedAttempts, lockedUntil, ...safe } = u
  return safe
}

// 记录登录日志
async function recordLoginLog(username, name, status, ip) {
  try {
    await pool.query(
      'INSERT INTO loginLogs (username, name, ip, location, status, time) VALUES (?, ?, ?, ?, ?, NOW())',
      [username, name || '匿名用户', ip || '127.0.0.1', '本机', status],
    )
  } catch (e) {
    /* 日志写入失败不阻断主流程 */
  }
}

// 登录
router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {}
    if (!username || !password) {
      return res.status(400).json({ code: 400, message: '请输入账号和密码', data: null })
    }

    const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username])
    const user = rows[0]
    if (!user || Number(user.status) !== 1) {
      await recordLoginLog(username, '', 0, req.ip)
      return res.status(400).json({ code: 400, message: '账号不存在或已被停用', data: null })
    }

    // 锁定检查
    if (user.lockedUntil && new Date(user.lockedUntil).getTime() > Date.now()) {
      await recordLoginLog(user.username, user.name, 0, req.ip)
      const remain = Math.ceil((new Date(user.lockedUntil).getTime() - Date.now()) / 60000)
      return res.status(400).json({ code: 400, message: `账号已锁定，请 ${remain} 分钟后再试`, data: { bizCode: 'ACCOUNT_LOCKED', failedAttempts: user.failedAttempts || MAX_LOGIN_ATTEMPTS } })
    }

    const ok = await bcrypt.compare(password, user.password || '')
    if (!ok) {
      const attempts = (Number(user.failedAttempts) || 0) + 1
      await recordLoginLog(user.username, user.name, 0, req.ip)
      if (attempts >= MAX_LOGIN_ATTEMPTS) {
        const lockedUntil = new Date(Date.now() + LOCK_MINUTES * 60000)
        await pool.query('UPDATE users SET failedAttempts = ?, lockedUntil = ? WHERE id = ?', [attempts, lockedUntil, user.id])
        return res.status(400).json({ code: 400, message: `密码连续错误 ${MAX_LOGIN_ATTEMPTS} 次，账号已锁定 ${LOCK_MINUTES} 分钟`, data: { bizCode: 'ACCOUNT_LOCKED', failedAttempts: attempts } })
      }
      await pool.query('UPDATE users SET failedAttempts = ? WHERE id = ?', [attempts, user.id])
      return res.status(400).json({ code: 400, message: `密码错误，还可尝试 ${MAX_LOGIN_ATTEMPTS - attempts} 次`, data: { bizCode: 'PASSWORD_WRONG', failedAttempts: attempts } })
    }

    // 登录成功：清零失败计数并签发 JWT
    await pool.query('UPDATE users SET failedAttempts = 0, lockedUntil = NULL WHERE id = ?', [user.id])
    await recordLoginLog(user.username, user.name, 1, req.ip)
    const token = jwt.sign(
      { id: user.id, username: user.username, roleCode: user.roleCode },
      JWT_SECRET,
      { expiresIn: JWT_EXPIRES_IN },
    )
    return res.json({ code: 200, message: 'success', data: { token, userInfo: stripPassword(user) } })
  } catch (e) {
    next(e)
  }
})

// 当前登录用户信息
router.get('/me', authRequired, async (req, res, next) => {
  try {
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id])
    const user = rows[0]
    if (!user || Number(user.status) !== 1) {
      return res.status(401).json({ code: 401, message: '账号已失效', data: null })
    }
    return res.json({ code: 200, message: 'success', data: stripPassword(user) })
  } catch (e) {
    next(e)
  }
})

router.patch('/profile', authRequired, async (req, res, next) => {
  try {
    const { name, phone, email, department, position, avatar } = req.body || {}
    if (!String(name || '').trim()) {
      return res.status(400).json({ code: 400, message: '姓名不能为空', data: null })
    }
    if (avatar && String(avatar).length > 2_000_000) {
      return res.status(413).json({ code: 413, message: '头像图片过大', data: null })
    }
    await pool.query(
      `UPDATE users
       SET name = ?, phone = ?, email = ?, department = ?, position = ?, avatar = ?
       WHERE id = ?`,
      [
        String(name).trim(),
        phone || null,
        email || null,
        department || null,
        position || null,
        avatar || '',
        req.user.id,
      ],
    )
    const [rows] = await pool.query('SELECT * FROM users WHERE id = ?', [req.user.id])
    return res.json({ code: 200, message: 'success', data: stripPassword(rows[0]) })
  } catch (e) {
    next(e)
  }
})

router.post('/change-password', authRequired, async (req, res, next) => {
  try {
    const { oldPassword, newPassword } = req.body || {}
    if (!oldPassword || !newPassword || String(newPassword).length < 8 || String(newPassword).length > 20) {
      return res.status(400).json({ code: 400, message: '新密码长度须为 8-20 位', data: null })
    }
    const classes = [
      /[a-z]/.test(newPassword),
      /[A-Z]/.test(newPassword),
      /\d/.test(newPassword),
      /[^A-Za-z0-9]/.test(newPassword),
    ].filter(Boolean).length
    if (classes < 3) {
      return res.status(400).json({ code: 400, message: '新密码强度不足：至少包含小写字母、大写字母、数字、特殊符号中的 3 类', data: null })
    }
    const [rows] = await pool.query('SELECT password FROM users WHERE id = ?', [req.user.id])
    if (!rows[0] || !(await bcrypt.compare(String(oldPassword), rows[0].password || ''))) {
      return res.status(400).json({ code: 400, message: '当前密码错误', data: null })
    }
    if (String(oldPassword) === String(newPassword)) {
      return res.status(400).json({ code: 400, message: '新密码不能与当前密码相同', data: null })
    }
    const hash = await bcrypt.hash(String(newPassword), 10)
    await pool.query(
      'UPDATE users SET password = ?, passwordChangedAt = NOW(), mustChangePassword = 0 WHERE id = ?',
      [hash, req.user.id],
    )
    return res.json({ code: 200, message: 'success', data: { success: true } })
  } catch (e) {
    next(e)
  }
})

// 忘记密码：按账号 + 预留手机号校验后重置密码（bcrypt 加密入库）
router.post('/reset-password', async (req, res, next) => {
  try {
    const { username, phone, newPassword } = req.body || {}
    if (!username || !phone || !newPassword || String(newPassword).length < 6) {
      return res.status(400).json({ code: 400, message: '参数不完整或新密码少于 6 位', data: null })
    }
    const [rows] = await pool.query('SELECT * FROM users WHERE username = ?', [username])
    const user = rows[0]
    if (!user || user.phone !== phone) {
      return res.status(400).json({ code: 400, message: '账号与预留手机号不匹配', data: null })
    }
    const hash = await bcrypt.hash(String(newPassword), 10)
    await pool.query('UPDATE users SET password = ?, passwordChangedAt = NOW() WHERE id = ?', [hash, user.id])
    return res.json({ code: 200, message: 'success', data: { username } })
  } catch (e) {
    next(e)
  }
})

export default router
