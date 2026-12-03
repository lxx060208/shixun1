// 后端数据同步桥：前端内存数据与 MySQL（经 Node.js 后端）之间的读写通道。
// 设计约定：
//   - 前端在启动时先「拉取」后端数据（hydrate），完成前不向远端「推送」，
//     避免用本地旧数据覆盖 MySQL 中队友/自己已更新的数据；
//   - 后续每次本地增删改，都会等待对应表写入后端（MySQL 持久化）再返回成功。
import request from './request.js'

let hydrated = false
let activeSyncWriters = 0
let upCache = { t: 0, val: false }
let lastSyncErrorAt = 0

export function markHydrated() {
  hydrated = true
}

export function resetHydrated() {
  hydrated = false
}

export function isHydrated() {
  return hydrated
}

export function isSyncWriteInProgress() {
  return activeSyncWriters > 0
}

export async function withSyncWrite(write) {
  activeSyncWriters += 1
  try {
    return await write()
  } finally {
    activeSyncWriters -= 1
  }
}

// 探测后端是否可用（带 3 秒缓存，避免频繁请求）
export async function backendUp(force = false) {
  const now = Date.now()
  if (!force && now - upCache.t < 3000) return upCache.val
  try {
    await request.get('/health')
    upCache = { t: now, val: true }
  } catch {
    upCache = { t: now, val: false }
  }
  return upCache.val
}

// 拉取整表
export async function pullTable(table) {
  return request.get(`/data/${table}`)
}

// 拉取所有业务表，用于启动加载及检测直接在 MySQL 中进行的变更。
export async function pullSnapshot() {
  return request.get('/data/snapshot')
}

export function reportSyncError(error) {
  const now = Date.now()
  if (now - lastSyncErrorAt < 5000) return
  lastSyncErrorAt = now
  console.error('[sync] 写入 MySQL 失败', error)
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event('samp:database-sync-error'))
  }
}

// 推送整表（清空后重插）。完成 hydration 前不推送。
export async function pushTable(table, rows) {
  if (!hydrated) throw new Error('数据库尚未完成加载，无法保存数据')
  return request.put(`/data/${table}`, rows)
}
