// [SAMP-BACKEND] 远程适配层：把前端 API 映射到 Node.js + MySQL 后端
// 修复: 所有 payload||data 未定义变量 → 正确传参
// 修复: longtext+CHECK(json_valid) 列队友后端不认，前端自动 stringify

import request from './request.js'

const BASE = '/data/'
const nowStr = () => new Date().toISOString().slice(0, 19).replace('T', ' ')

function user() { try { return JSON.parse(localStorage.getItem('samp_user') || '{}') } catch { return {} } }

// 队友后端用 longtext + CHECK(json_valid) 代替 MySQL JSON 类型，
// 但后端 prepareData 只认 dataType='json' 才 stringify，所以前端手动处理
// 所有 object/array 值自动 JSON.stringify
function stringifyJsonCols(payload) {
  if (!payload || typeof payload !== 'object') return payload
  const out = {}
  for (const [k, v] of Object.entries(payload)) {
    if (v !== null && v !== undefined && typeof v === 'object') {
      out[k] = JSON.stringify(v)
    } else {
      out[k] = v
    }
  }
  return out
}

// 队友后端 MySQL tinyint 列返回数字 0/1，Element Plus 组件（el-switch 等）要 boolean
// 统一把 enabled/locked/status/isActive 等 0|1 字段转 true|false
const BOOL_KEYS = new Set(['enabled', 'locked', 'isActive', 'mustChangePassword', 'autoInc'])
function normalizeBool(row) {
  if (!row || typeof row !== 'object') return row
  const out = { ...row }
  for (const k of BOOL_KEYS) {
    if (k in out && (out[k] === 0 || out[k] === 1)) out[k] = out[k] === 1
  }
  return out
}

// 队友后端 mysql2 把 DECIMAL 列返回 string 防精度丢失，
// 但 Vue 模板（row.price.toFixed(2)）直接调 number 方法 → 炸
const NUM_KEYS = new Set([
  'price', 'unitPrice', 'amount', 'qty', 'stock', 'balance',
  'totalAmount', 'avgAmount', 'orderCount', 'purchaseCount',
  'count', 'n', 'amount', 'rate', 'runningOrders',
])
function normalizeNumbers(row) {
  if (!row || typeof row !== 'object') return row
  const out = { ...row }
  for (const k of Object.keys(out)) {
    const v = out[k]
    if (NUM_KEYS.has(k) && typeof v === 'string') {
      const n = Number(v)
      if (!isNaN(n)) out[k] = n
    }
    // 递归处理嵌套对象（tracking 数组里的每个元素等）
    if (Array.isArray(v)) out[k] = v.map(item => typeof item === 'object' ? normalizeAll(item) : item)
    else if (v && typeof v === 'object') out[k] = normalizeAll(v)
  }
  return out
}
function normalizeAll(row) { return normalizeNumbers(normalizeBool(row)) }
function normalizeList(rows) {
  if (!Array.isArray(rows)) return rows
  return rows.map(normalizeAll)
}

async function all(table) { return normalizeList(await request.get(BASE + table)) }
async function one(table, id) { return normalizeAll(await request.get(BASE + table + '/' + id)) }
async function save(table, payload) {
  if (!payload) throw new Error('缺少保存数据')
  const body = stringifyJsonCols(payload)
  if (body.id !== undefined && body.id !== null && body.id !== '') return request.put(BASE + table + '/' + body.id, body)
  return request.post(BASE + table, body)
}
async function del(table, id) { return request.delete(BASE + table + '/' + id) }
async function where(table, w) { return normalizeList(await request.get(BASE + table, { params: { where: JSON.stringify(w) } })) }

// 通用: 拿记录 → merge → 保存
async function patch(table, id, extra) {
  const row = await one(table, id)
  return save(table, { ...row, ...extra })
}

function paginate(rows, params = {}, extra = {}) {
  const { keyword = '', page = 1, pageSize = 10 } = params || {}
  let list = rows.slice()
  const kw = String(keyword || '').trim()
  if (kw) { list = list.filter(r => Object.values(r).some(v => String(v ?? '').includes(kw))) }
  const total = list.length
  const start = (Number(page) - 1) * Number(pageSize)
  return { list: list.slice(start, start + Number(pageSize)), total, page: Number(page), pageSize: Number(pageSize), ...extra }
}

// ============= 鉴权 =============
// 登录：兼容两种调用方式 —— index.js 传 (username, password) 两个字符串，
// 直接 import 会传对象 { username, password }
export async function loginApi(arg1, arg2) {
  const body = (typeof arg1 === 'object')
    ? arg1
    : { username: arg1, password: arg2 }
  const r = await request.post('/auth/login', body)
  const token = r?.token
  const userInfo = r?.user
  if (token) localStorage.setItem('samp_token', token)
  if (userInfo) localStorage.setItem('samp_user', JSON.stringify(userInfo))
  return { token, userInfo }
}

export async function getUserInfoApi(id) {
  const u = await one('users', id); if (u) delete u.passwordChangedAt; return u
}

// resetPasswordApi: index.js 传 username, phone, newPassword 三个散参数
export async function resetPasswordApi(username, phone, newPassword) {
  const rows = await where('users', { username })
  const u = rows?.[0]
  if (!u) throw new Error('用户不存在')
  return save('users', { id: u.id, password: newPassword || '123456', passwordChangedAt: nowStr(), mustChangePassword: 1 })
}

export async function updateProfileApi(payload) {
  return save('users', payload)
}

// changePasswordApi: index.js 传 id, oldPassword, newPassword 三个散参数
// 后端 auth 路由只需要 oldPassword + newPassword，id 从 JWT token 里取
export async function changePasswordApi(id, oldPassword, newPassword) {
  return request.post('/auth/change-password', { oldPassword, newPassword })
}

// ============= 通知 =============
export async function getNotificationsApi() {
  const rows = await all('notifications'); return rows[0] || {}
}

export async function updateNotificationsApi(payload) {
  const rows = await all('notifications'); const cur = rows[0] || {}; return save('notifications', { ...cur, ...payload, id: cur.id })
}

// ============= 用户/角色/租户 =============
export async function getUserListApi() { return all('users') }
export async function saveUserApi(payload) { return save('users', payload) }
export async function deleteUserApi(id, currentUserId) { return del('users', id) }

export async function getRoleListApi() { return all('roles') }
export async function saveRoleApi(payload) { return save('roles', payload) }
export async function deleteRoleApi(id) { return del('roles', id) }

export async function getPermissionTreeApi() { return [] }
export async function getRolePermissionApi(roleCode) {
  const rows = await all('rolePermissions'); const r = rows.find(x => x.roleCode === roleCode); return r ? (r.permissionKeys || []) : []
}
export async function saveRolePermissionApi(roleCode, checkedKeys) {
  return save('rolePermissions', { roleCode, permissionKeys: checkedKeys || [] })
}

export async function getTenantListApi() { return all('tenants') }
export async function saveTenantApi(payload) { return save('tenants', payload) }
export async function deleteTenantApi(id) { return del('tenants', id) }

export async function getLoginLogsApi() { return all('loginLogs') }
export async function getOperationLogsApi() { return all('operationLogs') }

// ============= 备份（后端无此功能，占位） =============
export async function getBackupListApi() { return [] }
export async function backupApi() { return { ok: true, message: '远程模式下由 MySQL 持久化' } }
export async function restoreApi(backupId) { return { ok: true, message: '远程模式下由 MySQL 持久化' } }
export async function downloadBackupApi(backupId) { return { ok: true, message: '远程模式下由 MySQL 持久化' } }

// ============= 仪表盘/概览 =============
export async function getDashboardApi() {
  // 队友后端没 /stats/dashboard，从基础表自己聚合
  const [users, iotDevices, alarms, parks, plots, orders, shipments] = await Promise.all([
    all('users'), all('iotDevices'), all('alarmRealtimeList'),
    all('parkSummaries'), all('farmPlots'), all('salesOrders'), all('salesShipments'),
  ]).catch(() => [[],[],[],[],[],[],[]])
  const userCount = users.length
  const deviceOnline = iotDevices.filter(d => d.status === 'online').length
  const totalYield = parks.reduce((s, p) => s + (Number(p.yield) || 0), 0)
  const area = parks.reduce((s, p) => s + (Number(p.area) || 0), 0)
  const alarmPending = alarms.filter(a => a.status === '待处理' || a.status === 'pending').length
  const recentAlarms = alarms.slice(0, 6).map(a => ({ deviceName: a.deviceName || a.device, level: a.level, content: a.content || a.alarmType, time: a.time || a.createTime }))
  return {
    stats: {
      userCount, roleCount: 5, tenantCount: 1,
      parkCount: parks.length, area: Number(area) || 0,
      deviceCount: iotDevices.length, deviceOnline, deviceOnlineRate: iotDevices.length ? Math.round(deviceOnline / iotDevices.length * 100) : 0,
      alarmCount: alarms.length, pendingAlarm: alarmPending,
      plotCount: plots.length, plotArea: area,
      orderCount: orders.length, salesAmount: Math.round(orders.reduce((s, o) => s + (Number(o.amount) || 0), 0) * 100) / 100,
      totalYield: Math.round(totalYield * 100) / 100,
    },
    todos: [], alarms: recentAlarms, alarmCount: alarms.length,
  }
}

export async function getDataOverviewApi() {
  // overviewStats 用 Mock 静态值，parks 从 MySQL parkSummaries 拿，alarmTrend 用 Mock
  let parks = []
  try { parks = await all('parkSummaries') } catch {}
  return {
    stats: { parkCount: parks.length, area: parks.reduce((s, p) => s + (Number(p.area) || 0), 0), deviceOnlineRate: 96.4, alarmCount: 12, totalYield: parks.reduce((s, p) => s + (Number(p.yield) || 0), 0) },
    parks,
    alarmTrend: {
      dates: ['10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'],
      values: [8, 10, 15, 9, 14, 10, 12],
    },
  }
}
export async function getGisParksApi() { return all('gisParks') }
export async function getRealtimeMetricsApi() {
  // 静态常量：后端无此接口
  return {
    air: [
      { key: 'temp', label: '空气温度', value: 24.6, unit: '℃', min: 15, max: 35, icon: 'Sunny', color: '#e8590c' },
      { key: 'humidity', label: '空气湿度', value: 62, unit: '%', min: 40, max: 90, icon: 'Pouring', color: '#1c7ed6' },
      { key: 'co2', label: 'CO₂浓度', value: 612, unit: 'ppm', min: 400, max: 1200, icon: 'WindPower', color: '#7048e8' },
      { key: 'light', label: '光照强度', value: 32, unit: 'klx', min: 0, max: 80, icon: 'Sunrise', color: '#f59f00' },
    ],
    soil: [
      { key: 'soilTemp', label: '土壤温度', value: 19.8, unit: '℃', min: 10, max: 30, icon: 'Sunny', color: '#e8590c' },
      { key: 'soilHumidity', label: '土壤湿度', value: 41, unit: '%', min: 30, max: 70, icon: 'Pouring', color: '#1c7ed6' },
      { key: 'ec', label: 'EC值', value: 1.6, unit: 'mS/cm', min: 0.8, max: 3.0, icon: 'Odometer', color: '#2f9e44' },
      { key: 'ph', label: 'PH值', value: 6.8, unit: '', min: 5.5, max: 7.5, icon: 'ScaleToOriginal', color: '#0ca678' },
    ],
    water: [
      { key: 'waterTemp', label: '水温', value: 17.2, unit: '℃', min: 10, max: 28, icon: 'Sunny', color: '#e8590c' },
      { key: 'oxygen', label: '溶解氧', value: 7.8, unit: 'mg/L', min: 5, max: 12, icon: 'Ship', color: '#1c7ed6' },
      { key: 'waterPh', label: 'PH值', value: 7.1, unit: '', min: 6.5, max: 8.5, icon: 'ScaleToOriginal', color: '#0ca678' },
      { key: 'turbidity', label: '浊度', value: 2.4, unit: 'NTU', min: 0, max: 10, icon: 'Aim', color: '#7048e8' },
    ],
  }
}
export async function getWaterFertilizerApi() {
  // 全是静态聚合（后端无此接口）
  return {
    monthly: { months: ['6月', '7月', '8月', '9月', '10月', '11月'], water: [980, 1260, 1520, 1380, 1240, 1160], fertilizer: [3.2, 4.1, 4.8, 4.3, 3.9, 3.6] },
    summary: { monthWater: 1160, monthFertilizer: 3.6, coverage: 87, seasonForecast: 12.6 },
    forecastPie: [
      { name: '水稻', value: 4.2 }, { name: '番茄', value: 3.1 }, { name: '黄瓜', value: 2.4 },
      { name: '草莓', value: 1.8 }, { name: '其他果蔬', value: 1.1 },
    ],
    compare: { months: ['6月', '7月', '8月', '9月', '10月', '11月'], actual: [5.2, 6.8, 7.5, 7.1, 8.4, null], forecast: [5.0, 6.5, 7.2, 7.4, 8.0, 8.8] },
  }
}
export async function getDeviceDashboardApi() {
  // stats 从 MySQL deviceWorkOrders 聚合，图表全是静态 Mock
  let woCount = 0, runningWo = 0
  try {
    const wo = await all('deviceWorkOrders')
    woCount = wo.length
    runningWo = wo.filter(w => /处理中|进行中/.test(String(w.status || ''))).length
  } catch {}
  return {
    stats: { total: 11, online: 10, fault: 1, runningOrders: runningWo || 3 },
    onlineRate: { dates: ['10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'], values: [95.8, 96.9, 97.0, 96.4, 95.2, 96.4, 96.4] },
    fault: { dates: ['10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'], added: [2, 3, 1, 4, 3, 2, 3], fixed: [1, 3, 2, 3, 4, 3, 2] },
    typeDist: [
      { name: '传感器', value: 72 }, { name: '灌溉设备', value: 38 }, { name: '环境调控', value: 34 },
      { name: '监控摄像', value: 16 }, { name: '其他', value: 8 },
    ],
    workOrders: [], // 由 getDeviceWorkOrdersApi 单独获取
    permissions: { view: true, create: true, assign: true, execute: true },
  }
}
export async function getAlarmFarmPanelApi() {
  // stats 从 MySQL 实时数据聚合，trend/farmWeekly/farmOrders 用 Mock
  let realtime = [], farmOrders = []
  try { realtime = await all('alarmRealtimeList') } catch {}
  try { farmOrders = await all('farmWorkOrders') } catch {}
  return {
    stats: {
      today: realtime.length,
      severe: realtime.filter(a => a.level === '严重').length,
      farmOrderRate: 82,
      todayFarmTasks: farmOrders.length || 16,
    },
    trend: {
      dates: ['10-23', '10-24', '10-25', '10-26', '10-27', '10-28', '10-29', '10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'],
      env: [6, 8, 5, 10, 7, 6, 9, 6, 8, 11, 7, 9, 6, 7],
      device: [3, 4, 3, 2, 4, 5, 3, 2, 4, 3, 5, 4, 3, 3],
      security: [1, 1, 2, 1, 2, 1, 1, 0, 1, 1, 1, 1, 1, 2],
    },
    levelDist: [
      { name: '严重', value: 18 }, { name: '警告', value: 62 }, { name: '提示', value: 96 },
    ],
    farmWeekly: {
      days: ['周一', '周二', '周三', '周四', '周五', '周六', '周日'],
      done: [5, 7, 6, 8, 9, 4, 3],
      undone: [2, 1, 3, 1, 2, 2, 1],
    },
    farmOrders: [
      { id: 'FM-1105-01', task: '水稻收割收尾', plot: '南山园区 A-01 大田', owner: '王建国', progress: 100, status: '已完成' },
      { id: 'FM-1105-02', task: '番茄整枝打杈', plot: '南山园区 A-02 蔬菜大棚区', owner: '陈农艺', progress: 75, status: '进行中' },
      { id: 'FM-1105-03', task: '草莓追肥', plot: '南山园区 B-02 草莓园', owner: '陈农艺', progress: 40, status: '进行中' },
    ],
  }
}

// ============= 设备工单 =============
export async function getDeviceWorkOrdersApi(params = {}) { return all('deviceWorkOrders') }
export async function getDeviceMaintainersApi() {
  const rows = await all('users'); return rows.filter(u => u.roleCode === 'operator').map(u => u.name)
}
export async function createDeviceWorkOrderApi(payload) { return save('deviceWorkOrders', payload) }
export async function dispatchDeviceWorkOrderApi(id, payload) { return save('deviceWorkOrders', payload) }
export async function startDeviceWorkOrderApi(id) {
  return patch('deviceWorkOrders', id, { status: '进行中', startTime: nowStr() })
}
export async function executeDeviceWorkOrderApi(id, payload) { return save('deviceWorkOrders', payload) }
export async function returnDeviceWorkOrderToolsApi(id, payload = {}) { return save('deviceWorkOrders', payload) }

// ============= 远程控制 & 策略 =============
export async function getControlDevicesApi() {
  // 静态 Mock 数据（后端无此聚合）
  return {
    summary: { total: 29, running: 13, stopped: 15, offline: 1 },
    groups: [
      { park: '南山智慧农业示范园', devices: [
        { id: 'D-NS-101', name: '1 号大棚水泵', type: '水泵', location: '1 号大棚', status: 'running', power: 3.5, icon: 'Pouring' },
        { id: 'D-NS-102', name: '1 号大棚风机', type: '风机', location: '1 号大棚', status: 'stopped', power: 1.8, icon: 'WindPower' },
        { id: 'D-NS-103', name: '1 号大棚卷帘', type: '卷帘', location: '1 号大棚', status: 'running', power: 0.8, icon: 'Switch' },
        { id: 'D-NS-104', name: '1 号大棚补光灯', type: '补光灯', location: '1 号大棚', status: 'stopped', power: 2.0, icon: 'Sunny' },
        { id: 'D-NS-201', name: '2 号大棚水泵', type: '水泵', location: '2 号大棚', status: 'stopped', power: 3.5, icon: 'Pouring' },
        { id: 'D-NS-202', name: '2 号大棚风机', type: '风机', location: '2 号大棚', status: 'running', power: 1.8, icon: 'WindPower', alarm: '电流异常' },
        { id: 'D-NS-203', name: '2 号大棚卷帘', type: '卷帘', location: '2 号大棚', status: 'running', power: 0.8, icon: 'Switch' },
        { id: 'D-NS-204', name: '2 号大棚补光灯', type: '补光灯', location: '2 号大棚', status: 'running', power: 2.0, icon: 'Sunny' },
        { id: 'D-NS-301', name: '3 号大棚水泵', type: '水泵', location: '3 号大棚', status: 'offline', power: 3.5, icon: 'Pouring', alarm: '设备离线' },
        { id: 'D-NS-302', name: '3 号大棚风机', type: '风机', location: '3 号大棚', status: 'stopped', power: 1.8, icon: 'WindPower' },
        { id: 'D-NS-303', name: '3 号大棚卷帘', type: '卷帘', location: '3 号大棚', status: 'stopped', power: 0.8, icon: 'Switch' },
        { id: 'D-NS-304', name: '3 号大棚补光灯', type: '补光灯', location: '3 号大棚', status: 'stopped', power: 2.0, icon: 'Sunny' },
        { id: 'D-NS-B01', name: 'B-01 增氧机', type: '增氧机', location: 'B-01 水产区', status: 'running', power: 2.2, icon: 'Ship' },
      ]},
      { park: '清水有机蔬菜基地', devices: [
        { id: 'D-QS-401', name: '4 号大棚水泵', type: '水泵', location: '4 号大棚', status: 'running', power: 3.5, icon: 'Pouring' },
        { id: 'D-QS-402', name: '4 号大棚风机', type: '风机', location: '4 号大棚', status: 'running', power: 1.8, icon: 'WindPower' },
        { id: 'D-QS-403', name: '4 号大棚卷帘', type: '卷帘', location: '4 号大棚', status: 'running', power: 0.8, icon: 'Switch' },
        { id: 'D-QS-404', name: '4 号大棚补光灯', type: '补光灯', location: '4 号大棚', status: 'stopped', power: 2.0, icon: 'Sunny' },
        { id: 'D-QS-501', name: '5 号大棚水泵', type: '水泵', location: '5 号大棚', status: 'stopped', power: 3.5, icon: 'Pouring' },
        { id: 'D-QS-502', name: '5 号大棚风机', type: '风机', location: '5 号大棚', status: 'stopped', power: 1.8, icon: 'WindPower' },
        { id: 'D-QS-503', name: '5 号大棚卷帘', type: '卷帘', location: '5 号大棚', status: 'stopped', power: 0.8, icon: 'Switch' },
        { id: 'D-QS-504', name: '5 号大棚补光灯', type: '补光灯', location: '5 号大棚', status: 'running', power: 2.0, icon: 'Sunny' },
        { id: 'D-QS-601', name: '6 号大棚水泵', type: '水泵', location: '6 号大棚', status: 'running', power: 3.5, icon: 'Pouring' },
        { id: 'D-QS-602', name: '6 号大棚风机', type: '风机', location: '6 号大棚', status: 'stopped', power: 1.8, icon: 'WindPower' },
        { id: 'D-QS-603', name: '6 号大棚卷帘', type: '卷帘', location: '6 号大棚', status: 'running', power: 0.8, icon: 'Switch' },
        { id: 'D-QS-604', name: '6 号大棚补光灯', type: '补光灯', location: '6 号大棚', status: 'stopped', power: 2.0, icon: 'Sunny' },
      ]},
      { park: '花溪生态果园', devices: [
        { id: 'D-HX-H01', name: 'H-01 灌溉水泵', type: '水泵', location: 'H-01 柑橘园', status: 'stopped', power: 3.5, icon: 'Pouring' },
        { id: 'D-HX-H04', name: 'H-04 增氧机', type: '增氧机', location: 'H-04 葡萄园', status: 'running', power: 2.2, icon: 'Ship' },
      ]},
    ],
  }
}
export async function controlDeviceApi(id, action) {
  const r = await patch('iotDevices', id, { lastAction: action, lastControlTime: nowStr() })
  // 同时写控制日志
  save('controlLogs', { operator: user().name || '', device: id, action, channel: '手动', result: '执行', time: nowStr() }).catch(() => {})
  return r
}

export async function getLinkageStrategiesApi() {
  // strategies 尝试从 MySQL（可能无表），templates 静态
  let strategies = []
  try { strategies = await all('linkageStrategies') } catch {}
  if (!strategies.length) strategies = [
    { id: 'LS-001', name: '高温自动通风', target: '2 号大棚风机 + 卷帘', enabled: true, logic: 'AND',
      conditions: [{ metric: '空气温度', operator: '>', value: 30, unit: '℃' }, { metric: '空气湿度', operator: '>', value: 75, unit: '%' }],
      action: '开启风机与卷帘通风降温', lastTrigger: '2026-11-04 13:22:10' },
    { id: 'LS-002', name: '低湿自动灌溉', target: '1 号大棚水泵', enabled: true, logic: 'OR',
      conditions: [{ metric: '土壤湿度', operator: '<', value: 40, unit: '%' }, { metric: '土壤湿度变化率', operator: '<', value: -5, unit: '%/h' }],
      action: '启动水泵滴灌 20 分钟', lastTrigger: '2026-11-05 06:10:33' },
    { id: 'LS-003', name: '弱光自动补光', target: '2 号大棚补光灯', enabled: true, logic: 'AND',
      conditions: [{ metric: '光照强度', operator: '<', value: 20, unit: 'klx' }, { metric: '时段', operator: '在', value: '06:00-18:00', unit: '' }],
      action: '开启补光灯', lastTrigger: '2026-11-05 07:02:18' },
    { id: 'LS-004', name: '低溶氧增氧保护', target: 'B-01 增氧机', enabled: true, logic: 'OR',
      conditions: [{ metric: '溶解氧', operator: '<', value: 5, unit: 'mg/L' }, { metric: '水温', operator: '>', value: 26, unit: '℃' }],
      action: '开启增氧机并推送告警', lastTrigger: '2026-11-02 22:30:15' },
    { id: 'LS-005', name: '定时晨灌', target: '4 号大棚水泵 + 6 号大棚水泵', enabled: false, logic: '定时',
      conditions: [{ metric: '定时', operator: '每天', value: '06:00', unit: '' }],
      action: '启动水泵灌溉 30 分钟', lastTrigger: '2026-11-04 06:00:00' },
  ]
  return {
    strategies,
    templates: [
      { id: 'ST-01', name: '夏季降温模式', description: '温度>30℃ 开风机+卷帘，光照>60klx 半开遮阳', devices: '风机 / 卷帘 / 水泵', enabled: false },
      { id: 'ST-02', name: '冬季保温模式', description: '温度<8℃ 关闭卷帘，夜间补光灯定时补温', devices: '卷帘 / 补光灯', enabled: false },
      { id: 'ST-03', name: '育苗专用模式', description: '湿度维持 70-80%，弱光自动补光，晨昏各灌溉一次', devices: '水泵 / 补光灯 / 风机', enabled: true },
      { id: 'ST-04', name: '水产增氧模式', description: '溶氧<5mg/L 或夜间 00:00-05:00 增氧机常开', devices: '增氧机', enabled: true },
    ],
  }
}
export async function toggleStrategyApi(id, enabled) {
  return patch('linkageStrategies', id, { enabled: enabled === 1 || enabled === true })
}
export async function saveStrategyApi(payload) { return save('linkageStrategies', payload) }
export async function deleteStrategyApi(id) { return del('linkageStrategies', id) }
export async function toggleSceneTemplateApi(id, enabled) {
  return patch('sceneTemplates', id, { enabled: enabled === 1 || enabled === true })
}
export async function getControlGroupsApi() { return all('controlGroups') }
export async function toggleGroupLockApi(id, locked) {
  return patch('controlGroups', id, { locked: locked === 1 || locked === true })
}
export async function groupControlApi(id, action) {
  return save('controlLogs', { operator: user().name || '', device: '', action, channel: '批次', result: '执行', time: nowStr() })
}

// ============= 水肥 =============
export async function getFertilizerApi() {
  const [f, m] = await Promise.all([all('fertilizerFormulas'), all('fertilizerMachines')]);
  return { formulas: f, machines: m }
}
export async function saveFormulaApi(payload) { return save('fertilizerFormulas', payload) }
export async function deleteFormulaApi(id) { return del('fertilizerFormulas', id) }
export async function applyFormulaApi(machineId, formulaName) {
  return patch('fertilizerMachines', machineId, { currentFormula: formulaName, lastApplyTime: nowStr() })
}
export async function toggleMachineApi(id, action) {
  return patch('fertilizerMachines', id, { action, updateTime: nowStr() })
}

export async function getControlLogsApi() { return all('controlLogs') }
export async function getUtilityStatsApi() {
  // summary / daily 队友用静态数据（后端无聚合接口），byPark 从 MySQL 拿
  const rows = await all('utilityByPark')
  return {
    summary: { todayWater: 99.7, todayElectricity: 173, monthWater: 1160, monthElectricity: 4260 },
    daily: {
      dates: ['10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'],
      water: [152, 168, 145, 178, 162, 155, 99.7],
      electricity: [286, 302, 274, 318, 296, 288, 173],
    },
    byPark: rows,
  }
}

// ============= 告警中心 =============
export async function getAlarmRealtimeApi() {
  const rows = await all('alarmRealtimeList')
  const stats = {
    today: rows.length,
    pending: rows.filter(a => a.status === '待处置').length,
    confirmed: rows.filter(a => a.status === '已确认').length,
    handled: rows.filter(a => a.status === '已处置').length,
    archived: rows.filter(a => a.status === '已归档').length,
  }
  return { list: rows.sort((x, y) => String(y.time).localeCompare(String(x.time))), stats }
}

export async function confirmAlarmApi(id, operator, photos = []) {
  return patch('alarmRealtimeList', id, {
    status: '已确认', confirmedBy: operator, confirmedAt: nowStr(),
    photos: photos.length ? JSON.stringify(photos) : undefined,
  })
}

export async function handleAlarmApi(id, { operator, note, photos = [] } = {}) {
  const row = await one('alarmRealtimeList', id)
  // 先归档到 alarmHistoryList
  try {
    const hist = { ...row, status: '已处置', handledBy: operator, handledAt: nowStr(), handleNote: note, photos: photos.length ? JSON.stringify(photos) : undefined }
    await save('alarmHistoryList', { ...hist, id: undefined })
  } catch { /* 历史表可能不存在 */ }
  return patch('alarmRealtimeList', id, {
    status: '已处置', handledBy: operator, handledAt: nowStr(), handleNote: note,
    photos: photos.length ? JSON.stringify(photos) : undefined,
  })
}

export async function archiveAlarmApi(id, operator) {
  return patch('alarmRealtimeList', id, { status: '已归档', archivedBy: operator, archivedAt: nowStr() })
}

export async function getAlarmFlowApi() {
  const list = (await all('alarmRealtimeList')).sort((x, y) => String(y.time).localeCompare(String(x.time)))
  // 构建流程记录：每条告警展开为「产生→确认→处置→归档」节点
  const roleCache = new Map()
  const roleOf = async (name) => {
    if (!name) return ''
    if (roleCache.has(name)) return roleCache.get(name)
    try {
      const rows = await where('users', { name })
      const role = rows?.[0]?.roleCode || ''
      roleCache.set(name, role); return role
    } catch { return '' }
  }
  // 同步展开流程（role 暂时空，队友不依赖它）
  const records = []
  let rid = 1
  for (const a of list) {
    records.push({ id: rid++, alarmId: a.id, device: a.device, level: a.level, node: '告警产生', operator: '系统', role: '监测规则', time: a.time, remark: a.desc })
    if (a.confirmedAt) records.push({ id: rid++, alarmId: a.id, device: a.device, level: a.level, node: '确认', operator: a.confirmedBy, role: '', time: a.confirmedAt, remark: '已确认真实告警，进入处置环节' })
    if (a.handledAt) records.push({ id: rid++, alarmId: a.id, device: a.device, level: a.level, node: '处置', operator: a.handledBy, role: '', time: a.handledAt, remark: a.handleNote })
    if (a.archivedAt) records.push({ id: rid++, alarmId: a.id, device: a.device, level: a.level, node: '归档', operator: a.archivedBy, role: '', time: a.archivedAt, remark: '告警闭环完成，资料已归档' })
  }
  return {
    list,
    records,
    stats: {
      pending: list.filter(a => a.status === '待处置').length,
      confirmed: list.filter(a => a.status === '已确认').length,
      handled: list.filter(a => a.status === '已处置').length,
      archived: list.filter(a => a.status === '已归档').length,
    },
  }
}
export async function getAlarmRulesApi() { return all('alarmRules') }
export async function saveAlarmRuleApi(payload) { return save('alarmRules', payload) }
export async function toggleAlarmRuleApi(id, enabled) {
  return patch('alarmRules', id, { enabled: enabled === 1 || enabled === true })
}
export async function deleteAlarmRuleApi(id) { return del('alarmRules', id) }
export async function getAlarmHistoryApi(params = {}) {
  const rows = await all('alarmHistoryList'); return paginate(rows, params)
}
export async function getAlarmStatisticsApi() {
  // 全部静态聚合（后端无此接口）
  return {
    summary: {
      total14d: 176, today: 12, severeToday: 2, pendingToday: 4,
      monthTotal: 176, severeMonth: 18, avgHandleMinutes: 42, timelyRate: 92,
    },
    trend: {
      dates: ['10-23', '10-24', '10-25', '10-26', '10-27', '10-28', '10-29', '10-30', '10-31', '11-01', '11-02', '11-03', '11-04', '11-05'],
      env: [6, 8, 5, 10, 7, 6, 9, 6, 8, 11, 7, 9, 6, 7],
      device: [3, 4, 3, 2, 4, 5, 3, 2, 4, 3, 5, 4, 3, 3],
      security: [1, 1, 2, 1, 2, 1, 1, 0, 1, 1, 1, 1, 1, 2],
    },
    levelDist: [{ name: '严重', value: 18 }, { name: '警告', value: 62 }, { name: '提示', value: 96 }],
    typeDist: [{ name: '环境告警', value: 78 }, { name: '设备告警', value: 82 }, { name: '安防告警', value: 16 }],
    parkDist: [
      { name: '南山智慧农业示范园', value: 68 },
      { name: '清水有机蔬菜基地', value: 56 },
      { name: '花溪生态果园', value: 52 },
    ],
    handleDuration: { ranges: ['≤15 分钟', '16-30 分钟', '31-60 分钟', '>60 分钟'], values: [42, 58, 46, 30] },
    sourceDist: [
      { name: '环境告警', value: 93 }, { name: '设备告警', value: 42 }, { name: '安防告警', value: 17 },
    ],
  }
}

// ============= 产销订单 =============
export async function getProductsApi(params = {}) {
  const rows = await all('salesProducts')
  // 队友 ProductList.vue L61-63: summary.onShelf = res.onShelf  ← 顶层直接字段（不是 stats）
  const onShelf = rows.filter(r => r.status === '上架' || r.status === '在售').length
  const offShelf = rows.filter(r => r.status === '下架' || r.status === '已下架').length
  const lowStock = rows.filter(r => Number(r.stock || 0) < 200).length
  return {
    ...paginate(rows, params),
    onShelf,
    offShelf,
    lowStock,
  }
}
export async function getProductPlotOptionsApi() {
  const rows = await all('farmPlots'); return rows.map(p => ({ label: p.name, value: p.plotCode || p.name }))
}
export async function saveProductApi(payload) { return save('salesProducts', payload) }
export async function toggleProductStatusApi(id, status) {
  return patch('salesProducts', id, { status })
}
export async function deleteProductApi(id) { return del('salesProducts', id) }

export async function getOrdersApi(params = {}) {
  const rows = await all('salesOrders')
  const paid = rows.filter(r => /已发货|已完成|已签收/.test(String(r.status || '')))
  const stats = {
    pendingPay: rows.filter(r => /待支付/.test(String(r.status || ''))).length,
    shipped: rows.filter(r => /已发货/.test(String(r.status || ''))).length,
    completed: rows.filter(r => /已完成|已签收/.test(String(r.status || ''))).length,
    paidAmount: Math.round(paid.reduce((s, o) => s + (Number(o.amount) || 0), 0) * 100) / 100,
  }
  return { ...paginate(rows, params), stats }
}
export async function createOrderApi(payload) { return save('salesOrders', payload) }
export async function updateOrderStatusApi(id, status, payload = {}) {
  return save('salesOrders', { ...(await one('salesOrders', id)), status, ...payload })
}
export async function shipOrderApi(orderId, payload) { return save('salesShipments', payload) }
export async function getShipmentsApi(params = {}) {
  const rows = await all('salesShipments')
  const stats = {
    total: rows.length,
    inTransit: rows.filter(r => /运输中|已发货/.test(String(r.status || ''))).length,
    delivered: rows.filter(r => /已签收|已送达/.test(String(r.status || ''))).length,
    abnormal: rows.filter(r => /异常|退回|丢失/.test(String(r.status || ''))).length,
  }
  return { ...paginate(rows, params), stats }
}
export async function getCustomersApi(params = {}) {
  const rows = await all('salesCustomers')
  const orders = await all('salesOrders').catch(() => [])
  const paidOrders = orders.filter(o => /已发货|已完成|已签收/.test(String(o.status || '')))
  const custOrderMap = new Map()
  paidOrders.forEach(o => {
    const arr = custOrderMap.get(o.customerId) || []
    arr.push(o); custOrderMap.set(o.customerId, arr)
  })
  const decorated = rows.map(c => {
    const custOrders = custOrderMap.get(c.id) || []
    const amount = custOrders.reduce((s, o) => s + (Number(o.amount) || 0), 0)
    return {
      ...c,
      purchaseCount: custOrders.length,
      totalAmount: Math.round(amount * 100) / 100,
      avgAmount: custOrders.length ? Math.round(amount / custOrders.length * 100) / 100 : 0,
      latestOrder: custOrders.slice().sort((a, b) => String(b.createTime).localeCompare(String(a.createTime)))[0] || null,
      repeat: custOrders.length >= 2,
    }
  })
  // 队友 CustomerArchive.vue L11: analysis = reactive({ totalCustomers, aLevelCount, repeatCount, repurchaseRate })
  // L73: Object.assign(analysis, res.analysis)  ← 必须精确对齐！
  const totalCustomers = rows.length
  const aLevelCount = rows.filter(c => c.level === 'A').length
  const repeatCount = decorated.filter(c => c.repeat).length
  const repurchaseRate = totalCustomers ? Math.round(repeatCount / totalCustomers * 1000) / 10 : 0
  return {
    ...paginate(decorated, params),
    analysis: { totalCustomers, aLevelCount, repeatCount, repurchaseRate },
  }
}
export async function getCustomerOrdersApi(customerId) { return where('salesOrders', { customerId }) }
export async function saveCustomerApi(payload) { return save('salesCustomers', payload) }
export async function deleteCustomerApi(id) { return del('salesCustomers', id) }
export async function getSalesStatsApi() {
  // 精确复刻队友 Mock 返回结构（SalesStats.vue 逐字段读取）
  const [orders, customers, products] = await Promise.all([
    all('salesOrders').catch(() => []),
    all('salesCustomers').catch(() => []),
    all('salesProducts').catch(() => []),
  ])
  const paid = orders.filter(o => /已发货|已完成|已签收/.test(String(o.status || '')))
  const totalAmount = Math.round(paid.reduce((s, o) => s + (Number(o.amount) || 0), 0) * 100) / 100
  const totalQty = paid.reduce((s, o) => s + (Number(o.qty) || 0), 0)

  // repurchaseRate
  const custOrderCount = new Map()
  paid.forEach(o => custOrderCount.set(o.customerId, (custOrderCount.get(o.customerId) || 0) + 1))
  const repeatCount = Array.from(custOrderCount.values()).filter(c => c > 1).length
  const repurchaseRate = customers.length ? Math.round(repeatCount / customers.length * 1000) / 10 : 0
  const avgOrderAmount = paid.length ? Math.round(totalAmount / paid.length * 100) / 10 : 0

  // trend 14 天
  const today = new Date()
  const dates = []
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today); d.setDate(d.getDate() - i)
    dates.push(d.toISOString().slice(0, 10))
  }
  const trendAmount = dates.map(day => Math.round(paid.filter(o => String(o.createTime || '').slice(0, 10) === day).reduce((s, o) => s + (Number(o.amount) || 0), 0) * 100) / 100)
  const trendQty = dates.map(day => paid.filter(o => String(o.createTime || '').slice(0, 10) === day).reduce((s, o) => s + (Number(o.qty) || 0), 0))

  // hotProducts (队友需要数组！pageData.hotProducts.length 之前 undefined.length 崩了)
  const hotProducts = products.map(p => {
    const rows = paid.filter(o => o.productId === p.id)
    const qty = rows.reduce((s, o) => s + (Number(o.qty) || 0), 0)
    const amount = rows.reduce((s, o) => s + (Number(o.amount) || 0), 0)
    return { name: p.name, unit: p.unit, qty: Math.round(qty * 100) / 100, amount: Math.round(amount * 100) / 100 }
  }).filter(i => i.qty > 0).sort((a, b) => b.amount - a.amount)

  // categoryDist / parkDist
  const categoryMap = {}, parkMap = {}
  paid.forEach(o => {
    const product = products.find(p => p.id === o.productId)
    const category = product?.category || '其他'
    const amt = Number(o.amount) || 0
    categoryMap[category] = Math.round((categoryMap[category] || 0) + amt * 100) / 100
    parkMap[o.park] = Math.round((parkMap[o.park] || 0) + amt * 100) / 100
  })

  return {
    summary: { totalAmount, totalQty, orderCount: orders.length, repurchaseRate, avgOrderAmount },
    trend: { dates, amount: trendAmount, qty: trendQty },
    hotProducts,
    categoryDist: Object.entries(categoryMap).map(([name, value]) => ({ name, value })),
    parkDist: Object.entries(parkMap).map(([name, value]) => ({ name, value })),
  }
}

// ============= 农场管理（扩展） =============
export async function getFarmPlotsApi(params = {}) {
  const rows = await all('farmPlots'); return paginate(rows, params)
}
export async function saveFarmPlotApi(payload) { return save('farmPlots', payload) }
export async function deleteFarmPlotApi(id) { return del('farmPlots', id) }
export async function getFarmPlansApi(params = {}) {
  const rows = await all('farmPlans'); return paginate(rows, params)
}
export async function saveFarmPlanApi(payload) { return save('farmPlans', payload) }
export async function deleteFarmPlanApi(id) { return del('farmPlans', id) }
export async function getFarmOrdersApi(params = {}) {
  const rows = await all('farmWorkOrders'); return paginate(rows, params)
}
export async function createFarmOrderApi(payload) { return save('farmWorkOrders', payload) }
export async function assignFarmOrderApi(id, assigneeId) {
  return patch('farmWorkOrders', id, { assigneeId, status: '已分配', assignTime: nowStr() })
}
export async function updateFarmOrderStatusApi(id, status) {
  return patch('farmWorkOrders', id, { status })
}
export async function deleteFarmOrderApi(id) { return del('farmWorkOrders', id) }
export async function getMessagesApi() {
  const rows = await all('farmWorkMessages')
  const me = user()
  const name = me?.name || me?.realName || ''
  const list = rows
    .filter(m => !name || m.recipient === name)
    .sort((a, b) => String(b.createTime).localeCompare(String(a.createTime)))
  return {
    list,
    unread: list.filter(m => !m.read && m.read !== 1).length,
  }
}
export async function markMessagesReadApi(ids) {
  // 批量更新: 要么按 ids 标记，要么全部标记当前用户的未读
  const rows = await all('farmWorkMessages')
  const me = user()
  const name = me?.name || me?.realName || ''
  const toUpdate = rows.filter(m => {
    if (ids && ids.length) return ids.includes(m.id)
    return name && m.recipient === name && !m.read && m.read !== 1
  })
  for (const m of toUpdate) {
    await save('farmWorkMessages', { ...m, read: true })
  }
  return { success: true, updated: toUpdate.length }
}
export async function getMyFarmOrdersApi(params = {}) { return all('farmWorkOrders') }
export async function getFarmRecordsApi(params = {}) {
  const rows = await all('farmRecords'); return paginate(rows, params)
}
export async function saveFarmRecordApi(payload) { return save('farmRecords', payload) }
export async function deleteFarmRecordApi(id) { return del('farmRecords', id) }
export async function getFarmMaterialsApi(params = {}) {
  const rows = await all('farmMaterials'); return paginate(rows, params)
}
export async function saveFarmMaterialApi(payload) { return save('farmMaterials', payload) }
export async function deleteFarmMaterialApi(id) { return del('farmMaterials', id) }
export async function adjustFarmStockApi(id, { type, quantity } = {}) {
  const row = await one('farmMaterials', id)
  const current = Number(row.stock || 0)
  const delta = type === 'in' ? Number(quantity) : -Number(quantity)
  return save('farmMaterials', { ...row, stock: Math.max(0, current + delta), lastAdjustTime: nowStr() })
}
export async function getFarmPurchasesApi(params = {}) {
  const rows = await all('farmPurchases'); return paginate(rows, params)
}
export async function saveFarmPurchaseApi(payload) { return save('farmPurchases', payload) }
export async function deleteFarmPurchaseApi(id) { return del('farmPurchases', id) }
export async function getFarmHarvestApi(params = {}) {
  const rows = await all('farmHarvest'); return paginate(rows, params)
}
export async function saveFarmHarvestApi(payload) { return save('farmHarvest', payload) }
export async function deleteFarmHarvestApi(id) { return del('farmHarvest', id) }

// ============= 知识库 =============
export async function getKnowledgeOverviewApi() {
  const [a, e, c, p] = await Promise.all([
    all('knowledgeArticles').catch(() => []),
    all('knowledgeExperts').catch(() => []),
    all('knowledgeCategories').catch(() => []),
    all('pestLibrary').catch(() => []),
  ])
  const published = a.filter(x => x.status === '已发布')
  const experts = e.filter(x => x.status === '已入驻')
  const categories = c.map(cat => ({ ...cat, count: published.filter(x => x.category === cat.name).length }))
  const fields = ['植物保护', '土壤肥料', '设施园艺', '智慧农业', '农技推广', '农产品质量安全']
  return {
    stats: {
      expertCount: experts.length,
      articleCount: published.length,
      pestCount: p.length,
      planCount: p.filter(x => x.plan).length,
      totalViews: published.reduce((s, x) => s + (Number(x.views) || 0), 0),
    },
    fields: fields.map(name => ({ name, count: experts.filter(x => x.field === name).length })).filter(i => i.count > 0),
    categories,
    categoryDist: categories.filter(cat => cat.count > 0).map(cat => ({ name: cat.name, value: cat.count })),
    experts,
    latestArticles: published.slice().sort((x, y) => String(y.publishTime || y.updateTime).localeCompare(String(x.publishTime || x.updateTime))).slice(0, 8),
  }
}
export async function getKnowledgeExpertsApi(params = {}) {
  const rows = await all('knowledgeExperts'); return paginate(rows, params)
}
export async function saveKnowledgeExpertApi(payload) { return save('knowledgeExperts', payload) }
export async function auditKnowledgeExpertApi(id, action) {
  return patch('knowledgeExperts', id, { auditStatus: action, auditTime: nowStr() })
}
export async function deleteKnowledgeExpertApi(id) { return del('knowledgeExperts', id) }

export async function getKnowledgeArticlesApi(params = {}) {
  const rows = await all('knowledgeArticles')
  // plan / auditTime 可能是 null；tags 可能是 JSON string
  const decorated = rows.map(r => {
    const out = { ...r }
    if (typeof out.tags === 'string') { try { out.tags = JSON.parse(out.tags) } catch { out.tags = out.tags ? out.tags.split(',').map(s => s.trim()).filter(Boolean) : [] } }
    if (!Array.isArray(out.tags)) out.tags = []
    if (!out.publishTime && out.status === '已发布') out.publishTime = out.updateTime || createTime || nowStr()
    return out
  })
  const stats = {
    published: decorated.filter(r => r.status === '已发布').length,
    pending: decorated.filter(r => r.status === '待审核').length,
    draft: decorated.filter(r => r.status === '草稿').length,
  }
  return { ...paginate(decorated, params), stats }
}
export async function saveKnowledgeArticleApi(payload) { return save('knowledgeArticles', payload) }
export async function auditKnowledgeArticleApi(id, action, remark = '') {
  return patch('knowledgeArticles', id, { auditStatus: action, auditRemark: remark, auditTime: nowStr() })
}
export async function deleteKnowledgeArticleApi(id) { return del('knowledgeArticles', id) }

export async function getKnowledgeCategoriesApi() { return all('knowledgeCategories') }
export async function saveKnowledgeCategoryApi(payload) { return save('knowledgeCategories', payload) }
export async function deleteKnowledgeCategoryApi(id) { return del('knowledgeCategories', id) }
// 病虫害库：队友期望 { list, total, stats }
// 注意：知识库页（PostDisease.vue）不需要 plan 字段，方案库页（PestPlan.vue）需要 parse plan
async function loadPestLibrary(withPlan = true) {
  const rows = await all('pestLibrary')
  return rows.map(r => {
    const out = { ...r }
    // plan: MySQL 是 JSON 字符串，Vue 直接 out.plan.principle 要 parse
    if (typeof out.plan === 'string' && out.plan) {
      try { out.plan = JSON.parse(out.plan) } catch { out.plan = null }
    } else if (out.plan === null || out.plan === undefined) {
      out.plan = null
    }
    // crops: MySQL 可能是逗号字符串 "水稻,番茄"，队友模板当数组渲染
    if (typeof out.crops === 'string' && out.crops && !out.crops.includes('[')) {
      out.cropsList = out.crops.split(/[,，、]/).map(s => s.trim()).filter(Boolean)
    } else {
      out.cropsList = []
    }
    if (!withPlan) delete out.plan
    return out
  })
}

export async function getPestsApi(params = {}) {
  const all = await loadPestLibrary(false)
  const list = all
    .filter(p => {
      const { keyword = '', type = '', crop = '', severity = '' } = params
      if (type && p.type !== type) return false
      if (crop && !(p.crops || '').includes(crop)) return false
      if (severity && p.severity !== severity) return false
      const kw = String(keyword || '').trim()
      if (kw && !`${p.id} ${p.name} ${p.alias || ''} ${p.crops || ''} ${p.symptom || ''}`.includes(kw)) return false
      return true
    })
    .sort((a, b) => {
      if (a.type !== b.type) return a.type === '病害' ? -1 : 1
      if (a.severity !== b.severity) return a.severity === '高' ? -1 : 1
      return 0
    })
  // 队友 PestDisease.vue 期望：
  //   res.diseaseCount / res.insectCount / res.crops（都是顶层直接字段，不是 stats）
  const diseaseCount = all.filter(p => p.type === '病害').length
  const insectCount = all.filter(p => p.type === '虫害').length
  const crops = Array.from(new Set(all.map(p => (p.crops || '').split(/[,，、]/).map(s => s.trim()).filter(Boolean)).flat())).sort()
  return {
    list: list.slice((Number(params.page) - 1) * Number(params.pageSize || 8), Number(params.page) * Number(params.pageSize || 8)),
    total: list.length,
    page: Number(params.page) || 1,
    pageSize: Number(params.pageSize) || 8,
    diseaseCount,
    insectCount,
    crops,
  }
}

export async function getPestPlansApi(params = {}) {
  const all = await loadPestLibrary(true)
  const list = all
    .filter(p => p.plan !== null)
    .filter(p => {
      const { keyword = '', type = '' } = params
      if (type && p.type !== type) return false
      const kw = String(keyword || '').trim()
      if (kw) {
        const planText = p.plan ? `${p.plan.principle || ''} ${p.plan.drugs?.map(d => d.name).join(' ') || ''}` : ''
        if (!`${p.id} ${p.name} ${p.alias || ''} ${p.crops || ''} ${planText}`.includes(kw)) return false
      }
      return true
    })
  // 队友 PreventionPlan.vue L15: const stats = reactive({ total:0, disease:0, insect:0, drugs:0 })
  // L35: Object.assign(stats, res.stats)  ← 字段名必须精确对齐！
  const withPlan = all.filter(p => p.plan !== null)
  const drugs = new Set()
  withPlan.forEach(p => (p.plan?.drugs || []).forEach(d => d && drugs.add(d.name || d)))
  const stats = {
    total: withPlan.length,
    disease: withPlan.filter(p => p.type === '病害').length,
    insect: withPlan.filter(p => p.type === '虫害').length,
    drugs: drugs.size,
  }
  return { ...paginate(list, params), stats }
}

// ============= GIS / 环境 =============
export async function getOverviewApi(park = 'all') {
  const [iotDevices, alarms] = await Promise.all([all('iotDevices'), all('alarmRealtimeList')]).catch(() => [[],[]])
  const online = iotDevices.filter(d => d.status === 'online').length
  return { deviceCount: iotDevices.length, online, alarmCount: alarms.length }
}
export async function getWeatherApi() {
  const rows = await all('realtimeMetrics'); return rows[0]?.weather || []
}
export async function getSoilApi(range = '24h') {
  const rows = await all('realtimeMetrics'); return rows[0]?.soil || []
}
export async function getSoilTrendApi(range = '24h') {
  const rows = await all('realtimeMetrics'); return rows[0]?.soil || []
}
export async function getWaterPointsApi() { return all('gisParks') }
export async function getWaterApi(pointId = 'P1') { return { waterUsed: 0, forecast: [], compare: [] } }
export async function getVideoApi() { return all('iotDevices') }

// ============= 设备管理 =============
export async function getDevicesApi() { return all('iotDevices') }
export async function saveDeviceApi(data) { return save('iotDevices', data) }
export async function deleteDeviceApi(id) { return del('iotDevices', id) }
export async function toggleDeviceApi(id) {
  const row = await one('iotDevices', id)
  const currentStatus = Number(row.status) || 0
  return patch('iotDevices', id, { status: currentStatus === 1 ? 0 : 1, lastControlTime: nowStr() })
}

// ============= 历史 =============
export async function getHistoryApi({ type = 'all', keyword = '', page = 1, pageSize = 10 } = {}) {
  return all('controlLogs')
}
