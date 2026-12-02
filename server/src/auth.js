// 登录鉴权：bcrypt 校验 + 失败锁定 + JWT 令牌
import bcrypt from 'bcryptjs'
import jwt from 'jsonwebtoken'
import { queryOne } from './db.js'

const MAX_LOGIN_ATTEMPTS = Number(process.env.MAX_LOGIN_ATTEMPTS || 5)
const LOCK_MINUTES = Number(process.env.LOCK_MINUTES || 10)
const CAPTCHA_ESCALATE_AT = Number(process.env.CAPTCHA_ESCALATE_AT || 3)
const JWT_SECRET = process.env.JWT_SECRET || 'samp-local-dev-secret-2026'
const JWT_EXPIRES = process.env.JWT_EXPIRES || '7d'

export function stripPassword(user) {
  if (!user) return user
  const { password, failedAttempts, lockedUntil, ...safe } = user
  return safe
}

/** 签发令牌：payload 带 uid 与签发时间，改密后旧令牌失效 */
export function signToken(user) {
  return jwt.sign(
    { uid: user.id, username: user.username, roleCode: user.roleCode, iatSec: Math.floor(Date.now() / 1000) },
    JWT_SECRET,
    { expiresIn: JWT_EXPIRES },
  )
}

/** 校验令牌，返回用户（含权限点）或 null */
export async function verifyToken(token) {
  if (!token) return null
  let payload
  try { payload = jwt.verify(token, JWT_SECRET) } catch { return null }
  const user = await queryOne('SELECT * FROM users WHERE id = ? AND status = 1', [payload.uid])
  if (!user) return null
  // 改密后签发的令牌才有效（兼容 DATETIME 字符串）
  if (user.passwordChangedAt) {
    const changed = new Date(user.passwordChangedAt).getTime()
    if (!Number.isNaN(changed) && payload.iatSec * 1000 < changed) return null
  }
  const perm = await queryOne('SELECT permissionKeys FROM rolePermissions WHERE roleCode = ?', [user.roleCode])
  let permissions = []
  if (perm?.permissionKeys) {
    try { permissions = typeof perm.permissionKeys === 'string' ? JSON.parse(perm.permissionKeys) : perm.permissionKeys } catch { permissions = [] }
  }
  return { ...stripPassword(user), permissions }
}

/** 登录：返回 { ok, needCaptcha, locked, user, token, message } */
export async function login(username, password) {
  const user = await queryOne('SELECT * FROM users WHERE username = ?', [username])
  if (!user) return { ok: false, needCaptcha: true, message: '账号或密码错误' }

  // 锁定检查
  if (user.lockedUntil) {
    const until = new Date(user.lockedUntil).getTime()
    if (!Number.isNaN(until) && Date.now() < until) {
      return { ok: false, locked: true, message: `账号已锁定，请于 ${user.lockedUntil} 后重试` }
    }
    // 锁定到期，重置计数
    await queryOne('UPDATE users SET failedAttempts = 0, lockedUntil = NULL WHERE id = ?', [user.id])
    user.failedAttempts = 0
  }

  // 密码校验：兼容 bcrypt 哈希与实训阶段的明文
  let matched = false
  if (user.password?.startsWith('$2')) {
    try { matched = await bcrypt.compare(String(password || ''), user.password) } catch { matched = false }
  } else {
    matched = String(password || '') === String(user.password || '')
  }

  if (!matched) {
    const attempts = (user.failedAttempts || 0) + 1
    const lockedUntil = attempts >= MAX_LOGIN_ATTEMPTS
      ? new Date(Date.now() + LOCK_MINUTES * 60 * 1000).toISOString().slice(0, 19).replace('T', ' ')
      : null
    await queryOne('UPDATE users SET failedAttempts = ?, lockedUntil = ? WHERE id = ?', [attempts, lockedUntil, user.id])
    return {
      ok: false,
      needCaptcha: attempts >= CAPTCHA_ESCALATE_AT,
      attemptsLeft: Math.max(0, MAX_LOGIN_ATTEMPTS - attempts),
      locked: !!lockedUntil,
      message: lockedUntil ? `失败次数过多，账号锁定 ${LOCK_MINUTES} 分钟` : '账号或密码错误',
    }
  }

  // 登录成功：清零失败次数
  await queryOne('UPDATE users SET failedAttempts = 0, lockedUntil = NULL WHERE id = ?', [user.id])
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ')
  await queryOne('INSERT INTO loginLogs (username,name,ip,location,browser,os,status,time) VALUES (?,?,?,?,?,?,?,?)',
    [user.username, user.name, '', '', '', '', 1, now])

  const safe = stripPassword(await queryOne('SELECT * FROM users WHERE id = ?', [user.id]))
  return { ok: true, user: safe, token: signToken(user), message: '登录成功' }
}

/** 修改密码：bcrypt 哈希 + 写 passwordChangedAt 使旧令牌失效 */
export async function changePassword(userId, oldPwd, newPwd) {
  const user = await queryOne('SELECT * FROM users WHERE id = ?', [userId])
  if (!user) return { ok: false, message: '用户不存在' }
  let matched = false
  if (user.password?.startsWith('$2')) {
    try { matched = await bcrypt.compare(String(oldPwd || ''), user.password) } catch { matched = false }
  } else {
    matched = String(oldPwd || '') === String(user.password || '')
  }
  if (!matched) return { ok: false, message: '原密码不正确' }
  if (!/^(?=.*[A-Za-z])(?=.*\d)[\w!@#$%^&*]{8,20}$/.test(String(newPwd || ''))) {
    return { ok: false, message: '新密码需 8-20 位且同时包含字母和数字' }
  }
  const hash = await bcrypt.hash(String(newPwd), 10)
  const now = new Date().toISOString().slice(0, 19).replace('T', ' ')
  await queryOne('UPDATE users SET password = ?, passwordChangedAt = ?, mustChangePassword = 0 WHERE id = ?', [hash, now, userId])
  return { ok: true, message: '密码修改成功' }
}
