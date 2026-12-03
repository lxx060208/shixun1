// 智慧农业综合管理平台「登录与个人中心」模块 - 本地数据缓存层
// 设计说明：
//   localStorage 用作离线缓存；后端可用时以 MySQL 为主存储并同步写入。
//   数据表结构如下：
//     users             用户表（含 password 字段，初始默认 123456）
//     roles             角色表
//     tenants           租户表
//     loginLogs         登录日志表
//     operationLogs     操作日志表
//     notifications     消息通知设置
//     rolePermissions   角色权限映射（roleCode -> 权限 key 数组）
//   本地首次启动以 mock.js 的种子数据初始化；首次连接后由 MySQL 数据覆盖缓存。
import {
  users as seedUsers,
  roles as seedRoles,
  tenants as seedTenants,
  loginLogs as seedLoginLogs,
  operationLogs as seedOperationLogs,
  notificationsDefaults as seedNotifications,
  rolePermissions as seedRolePermissions,
} from './mock'
import { pushTable, reportSyncError, isHydrated, withSyncWrite } from './sync'

export const DB_KEY = 'samp_db_v1'

// 归一化：确保每个用户都具备密码与头像字段（兼容历史数据）
const normalizeUsers = (list) =>
  list.map((u) => ({ password: '123456', avatar: '', ...u }))

const buildSeedDB = () => ({
  users: normalizeUsers(JSON.parse(JSON.stringify(seedUsers))),
  roles: JSON.parse(JSON.stringify(seedRoles)),
  tenants: JSON.parse(JSON.stringify(seedTenants)),
  loginLogs: JSON.parse(JSON.stringify(seedLoginLogs)),
  operationLogs: JSON.parse(JSON.stringify(seedOperationLogs)),
  notifications: JSON.parse(JSON.stringify(seedNotifications)),
  rolePermissions: JSON.parse(JSON.stringify(seedRolePermissions)),
})

// 种子数据 schema 版本号，用于驱动角色权限等字典类数据的增量升级
// 升级规则：每个角色的权限点数量 ≥ 种子数量时，保留用户自定义的权限配置；
//          若种子里更多（说明代码升级后新增了模块权限），则用种子覆盖旧值
const SCHEMA_VER = 2

// 增量补齐用户：将种子中新增的用户（按 username 判重）并入已保存数据，
// 已存在的用户保留其修改（密码/头像/状态等），仅追加种子里的新人员
const mergeUsers = (saved, seed) => {
  const names = new Set(saved.map((u) => u.username))
  return [...saved, ...seed.filter((u) => !names.has(u.username))]
}

function loadDB() {
  try {
    const raw = localStorage.getItem(DB_KEY)
    if (raw) {
      const data = JSON.parse(raw)
      const seed = buildSeedDB()
      const savedVer = Number(data.__schemaVer || 1)
      // 增量升级 rolePermissions：用种子中新增的权限点补齐旧数据
      const rp = { ...(data.rolePermissions || {}) }
      Object.entries(seed.rolePermissions).forEach(([roleCode, seedPerms]) => {
        const saved = rp[roleCode] || []
        // 种子里有权限而持久化里缺失的（代码升级新增的模块权限点），需要补齐
        const merged = [...new Set([...saved, ...seedPerms])]
        rp[roleCode] = merged
      })
      return {
        __schemaVer: SCHEMA_VER,
        users: normalizeUsers(mergeUsers(data.users || [], seed.users)),
        roles: data.roles || seed.roles,
        tenants: data.tenants || seed.tenants,
        loginLogs: data.loginLogs || seed.loginLogs,
        operationLogs: data.operationLogs || seed.operationLogs,
        notifications: { ...seed.notifications, ...(data.notifications || {}) },
        rolePermissions: rp,
      }
    }
  } catch (e) {
    console.warn('[db] 数据库数据解析失败，已重建', e)
  }
  return { __schemaVer: SCHEMA_VER, ...buildSeedDB() }
}

export const db = loadDB()

export const users = db.users
export const roles = db.roles
export const tenants = db.tenants
export const loginLogs = db.loginLogs
export const operationLogs = db.operationLogs
export const notifications = db.notifications
export const rolePermissions = db.rolePermissions

function persistLocal() {
  localStorage.setItem(DB_KEY, JSON.stringify(db))
}

let dbSyncInFlight = null

async function syncDbToBackend() {
  if (!isHydrated()) throw new Error('数据库尚未完成加载，请稍后重试')
  let roleCode = ''
  try {
    roleCode = JSON.parse(localStorage.getItem('samp_user') || 'null')?.roleCode || ''
  } catch (error) {
    throw new Error('登录状态读取失败，系统数据未保存')
  }
  if (!roleCode) throw new Error('登录状态已失效，系统数据未保存')

  const writes = roleCode === 'admin'
    ? [
        pushTable('users', db.users),
        pushTable('roles', db.roles),
        pushTable('tenants', db.tenants),
        pushTable('loginLogs', db.loginLogs),
        pushTable('operationLogs', db.operationLogs),
        pushTable('notifications', [{ id: 1, ...db.notifications }]),
        pushTable('rolePermissions', Object.entries(db.rolePermissions).map(([code, permissionKeys]) => ({ roleCode: code, permissionKeys }))),
      ]
    : roleCode === 'manager'
      ? [pushTable('notifications', [{ id: 1, ...db.notifications }])]
      : []
  if (!writes.length) throw new Error(`当前账号（${roleCode}）无权保存系统设置`)
  await Promise.all(writes)
}

// 整库落盘并等待 MySQL 确认，避免界面先提示成功而数据库写入仍在防抖队列中。
export async function persist() {
  persistLocal()
  if (dbSyncInFlight) {
    return withSyncWrite(async () => {
      await dbSyncInFlight
      return syncDbToBackend()
    })
  }
  dbSyncInFlight = withSyncWrite(syncDbToBackend)
  try {
    await dbSyncInFlight
  } catch (e) {
    reportSyncError(e)
    throw e
  } finally {
    dbSyncInFlight = null
  }
}

// 从后端拉取数据并覆盖本地内存（原地替换，保持已导出的引用不变）
export function hydrateDb(data) {
  if (!data) return
  const replaceArr = (target, arr) => {
    if (Array.isArray(arr)) target.splice(0, target.length, ...arr)
  }
  replaceArr(db.users, data.users)
  replaceArr(db.roles, data.roles)
  replaceArr(db.tenants, data.tenants)
  replaceArr(db.loginLogs, data.loginLogs)
  replaceArr(db.operationLogs, data.operationLogs)

  // notifications 为单行对象
  if (Array.isArray(data.notifications) && data.notifications[0]) {
    for (const k in db.notifications) delete db.notifications[k]
    Object.assign(db.notifications, data.notifications[0])
  }
  // rolePermissions 为 { roleCode: [keys] } 映射
  if (Array.isArray(data.rolePermissions)) {
    for (const k in db.rolePermissions) delete db.rolePermissions[k]
    data.rolePermissions.forEach((r) => { db.rolePermissions[r.roleCode] = r.permissionKeys })
  }
}

// 首次加载仅写入本地缓存；MySQL 快照完成后再允许业务变更触发远端写入。
persistLocal()

// 重置数据库：清空本地数据并刷新，下次启动以种子数据重新建库
export function resetDB() {
  localStorage.removeItem(DB_KEY)
  window.location.reload()
}