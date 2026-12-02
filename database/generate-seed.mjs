// 种子数据生成脚本：从 src/api/mock.js、src/api/iot.js 读取种子数据，
// 生成可直接在 MySQL-Front 中导入的 seed.sql。
// 运行方式（在项目根目录）：
//   node database/generate-seed.mjs
import { fileURLToPath } from 'url'
import path from 'path'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

// ---- 为 iot.js 提供最小 localStorage/window 兼容层，使其在 Node 下可导入 ----
if (typeof globalThis.localStorage === 'undefined') {
  globalThis.localStorage = {
    getItem: () => null,
    setItem: () => {},
    removeItem: () => {},
  }
}
if (typeof globalThis.window === 'undefined') {
  globalThis.window = globalThis
}

const mock = await import('../src/api/mock.js')
const iot = await import('../src/api/iot.js')

// 默认密码 123456 的 bcrypt 哈希（cost=10，所有种子用户统一使用）
// 后端用 bcrypt.compare('123456', hash) 即可通过校验，无需在生成脚本里再次计算
const PASSWORD_HASH = '$2b$10$GA1vQX3MW6jka8xrlgmV6.C6H2R7lUMj2co06Ap.2ScIckaT2guFy'

// ---- 工具函数 ----
function escapeSql(str) {
  return String(str).replace(/\\/g, '\\\\').replace(/'/g, "''")
}

function sqlVal(v) {
  if (v === null || v === undefined) return 'NULL'
  if (typeof v === 'string' && v === '') return 'NULL'
  if (typeof v === 'boolean') return v ? '1' : '0'
  if (typeof v === 'number') return String(v)
  if (typeof v === 'object') return `'${escapeSql(JSON.stringify(v))}'`
  return `'${escapeSql(v)}'`
}

function buildInsert(table, columns, rows) {
  if (!rows || rows.length === 0) return ''
  const colSql = columns.map((c) => `\`${c}\``).join(', ')
  const valueLines = rows.map((r) => {
    const vals = columns.map((c) => sqlVal(r[c]))
    return `  (${vals.join(', ')})`
  })
  return `INSERT INTO \`${table}\` (${colSql}) VALUES\n${valueLines.join(',\n')};\n`
}

const out = []
out.push('-- 智慧农业综合管理平台（SAMP）种子数据')
out.push('-- 使用前请先执行 schema.sql 建库建表')
out.push("SET NAMES utf8mb4;\n")

// ============================================================
// 一、用户与权限域
// ============================================================
const users = mock.users.map((u) => ({
  ...u,
  password: PASSWORD_HASH,
  failedAttempts: 0,
  lockedUntil: null,
  passwordChangedAt: null,
  mustChangePassword: 0,
}))
out.push(buildInsert('users', [
  'id', 'username', 'name', 'phone', 'email', 'roleCode', 'department', 'position',
  'status', 'password', 'avatar', 'failedAttempts', 'lockedUntil', 'passwordChangedAt', 'mustChangePassword', 'createTime',
], users))

out.push(buildInsert('roles', ['id', 'code', 'name', 'description', 'createTime'], mock.roles))
out.push(buildInsert('tenants', [
  'id', 'code', 'name', 'contact', 'phone', 'userQuota', 'storageQuota', 'plotQuota', 'expireTime', 'status', 'createTime',
], mock.tenants))

const rolePermissions = Object.entries(mock.rolePermissions).map(([roleCode, permissionKeys]) => ({
  roleCode,
  permissionKeys,
}))
out.push(buildInsert('rolePermissions', ['roleCode', 'permissionKeys'], rolePermissions))

out.push(buildInsert('notifications', [
  'id', 'inSite', 'sms', 'wechat', 'email', 'quietEnabled', 'quietStart', 'quietEnd',
], [{ id: 1, ...mock.notificationsDefaults }]))

out.push(buildInsert('loginLogs', ['id', 'username', 'name', 'ip', 'location', 'browser', 'os', 'status', 'time'], mock.loginLogs))
out.push(buildInsert('operationLogs', ['id', 'username', 'name', 'module', 'operation', 'content', 'ip', 'time'], mock.operationLogs))

// ============================================================
// 二、物联网感知与远程控制域
// ============================================================
out.push(buildInsert('iotDevices', ['id', 'name', 'type', 'typeName', 'location', 'park', 'frequency', 'status', 'lastOnline', 'maintenanceTools'], await iot.getDevicesApi()))
out.push(buildInsert('controlDeviceGroups', ['park', 'devices'], mock.controlDeviceGroups))
out.push(buildInsert('linkageStrategies', ['id', 'name', 'target', 'enabled', 'logic', 'conditions', 'action', 'lastTrigger'], mock.linkageStrategies))
out.push(buildInsert('sceneTemplates', ['id', 'name', 'description', 'devices', 'enabled'], mock.sceneTemplates))
out.push(buildInsert('controlGroups', ['id', 'name', 'type', 'deviceCount', 'locked', 'lockReason', 'devices'], mock.controlGroups))
out.push(buildInsert('fertilizerFormulas', ['id', 'name', 'crop', 'stage', 'n', 'p', 'k', 'ec', 'ph', 'usage'], mock.fertilizerFormulas))
out.push(buildInsert('fertilizerMachines', ['id', 'name', 'location', 'status', 'mode', 'currentFormula', 'flowRate', 'tankLevel', 'todayWater', 'todayFertilizer'], mock.fertilizerMachines))
out.push(buildInsert('controlLogs', ['id', 'operator', 'role', 'device', 'action', 'channel', 'result', 'time'], mock.controlLogs))

// ============================================================
// 三、数据展示与园区概览域（只读）
// ============================================================
out.push(buildInsert('parkSummaries', ['name', 'area', 'yield'], mock.parkSummaries))
out.push(buildInsert('gisParks', ['id', 'name', 'plots', 'greenhouses', 'sensors'], mock.gisParks))
out.push(buildInsert('utilityByPark', ['name', 'water', 'electricity'], mock.utilityByPark))
out.push(buildInsert('alarmStatisticsSummary', [
  'id', 'total14d', 'today', 'severeToday', 'pendingToday', 'monthTotal', 'severeMonth', 'avgHandleMinutes', 'timelyRate', 'archiveRate',
], [{ id: 1, ...mock.alarmStatisticsSummary }]))
out.push(buildInsert('realtimeMetrics', ['id', 'air', 'soil', 'water'], [{ id: 1, ...mock.realtimeMetrics }]))

// ============================================================
// 四、告警管理域
// ============================================================
out.push(buildInsert('alarmRules', [
  'id', 'name', 'target', 'metric', 'operator', 'threshold', 'unit', 'duration', 'level', 'notify', 'scope', 'enabled', 'creator', 'createTime', 'lastTriggerTime',
], mock.alarmRules))
out.push(buildInsert('alarmRealtimeList', [
  'id', 'device', 'park', 'plot', 'source', 'type', 'level', 'value', 'threshold', 'time', 'status', 'ruleName', 'desc', 'confirmedBy', 'confirmedAt', 'handledBy', 'handledAt', 'handleNote', 'archivedBy', 'archivedAt',
], mock.alarmRealtimeList))
out.push(buildInsert('alarmHistoryList', [
  'id', 'device', 'park', 'plot', 'source', 'type', 'level', 'value', 'threshold', 'time', 'status', 'handler', 'durationMin',
], mock.alarmHistoryList))

// ============================================================
// 五、生产农事管理域
// ============================================================
out.push(buildInsert('farmPlots', [
  'id', 'plotCode', 'name', 'area', 'crop', 'location', 'soilType', 'owner', 'coverImage', 'status', 'createTime', 'updateTime',
], mock.farmPlots))
out.push(buildInsert('farmers', ['id', 'name', 'park', 'specialty'], mock.farmers))
out.push(buildInsert('farmPlans', [
  'id', 'planName', 'plot', 'crop', 'operationType', 'startDate', 'endDate', 'executor', 'status', 'createTime', 'updateTime', 'orderNo', 'workOrderId', 'workOrderStatus',
], mock.farmPlans))
out.push(buildInsert('farmWorkOrders', [
  'id', 'orderNo', 'title', 'plot', 'taskType', 'assignee', 'deadline', 'status', 'createTime', 'updateTime', 'planId',
], mock.farmWorkOrders))
out.push(buildInsert('farmRecords', [
  'id', 'orderNo', 'plot', 'taskType', 'worker', 'workHours', 'materials', 'consumed', 'harvestQty', 'harvestBatchNo', 'harvestProductId', 'images', 'remark', 'recordTime', 'createTime', 'updateTime',
], mock.farmRecords))
out.push(buildInsert('farmMaterials', [
  'id', 'name', 'category', 'spec', 'unit', 'stock', 'threshold', 'location', 'createTime', 'updateTime',
], mock.farmMaterials))
out.push(buildInsert('farmPurchases', [
  'id', 'purchaseNo', 'material', 'supplier', 'quantity', 'unit', 'unitPrice', 'amount', 'purchaser', 'purchaseTime', 'createTime', 'updateTime',
], mock.farmPurchases))
out.push(buildInsert('farmHarvest', [
  'id', 'batchNo', 'plot', 'crop', 'harvestDate', 'gradeA', 'gradeB', 'gradeC', 'quantity', 'orderNo', 'createTime', 'updateTime',
], mock.farmHarvest))
out.push(buildInsert('deviceWorkOrders', [
  'id', 'device', 'deviceCode', 'type', 'park', 'location', 'priority', 'description', 'reporterId', 'reporter', 'reportedAt', 'assignee', 'progress', 'status', 'createTime', 'deadline', 'startTime', 'finishTime', 'consumed', 'fixedTools', 'logs',
], mock.deviceWorkOrders))

// ============================================================
// 六、产销订单管理域
// ============================================================
out.push(buildInsert('salesProducts', [
  'id', 'name', 'category', 'variety', 'grade', 'spec', 'unit', 'price', 'stock', 'park', 'plotCode', 'crop', 'status', 'image', 'description', 'updateTime',
], mock.salesProducts))
out.push(buildInsert('salesCustomers', ['id', 'name', 'type', 'contact', 'phone', 'level', 'address', 'remark', 'createTime'], mock.salesCustomers))
out.push(buildInsert('salesOrders', [
  'id', 'orderNo', 'customerId', 'customer', 'customerLevel', 'productId', 'product', 'productSpec', 'unit', 'unitPrice', 'qty', 'amount', 'park', 'plotCode', 'plot', 'crop', 'plotOwner', 'batchNo', 'status', 'createTime', 'payTime', 'shipTime', 'finishTime', 'logisticsCompany', 'logisticsNo', 'remark',
], mock.salesOrders))
out.push(buildInsert('salesShipments', [
  'id', 'orderId', 'orderNo', 'customer', 'product', 'qty', 'unit', 'logisticsCompany', 'logisticsNo', 'shipTime', 'status', 'receiver', 'address', 'tracking',
], mock.salesShipments))

// ============================================================
// 七、农业知识与病虫害库域
// ============================================================
out.push(buildInsert('knowledgeCategories', ['id', 'name', 'description'], mock.knowledgeCategories))
out.push(buildInsert('knowledgeExperts', [
  'id', 'name', 'title', 'field', 'organization', 'years', 'specialty', 'intro', 'phone', 'email', 'status', 'joinTime', 'avatar',
], mock.knowledgeExperts))
out.push(buildInsert('knowledgeArticles', [
  'id', 'title', 'category', 'expertId', 'summary', 'content', 'tags', 'publishTime', 'views', 'status', 'recommend', 'auditRemark', 'author',
], mock.knowledgeArticles))
out.push(buildInsert('pestLibrary', [
  'id', 'name', 'type', 'alias', 'crops', 'severity', 'feature', 'symptom', 'rule', 'plan',
], mock.pestLibrary))

const fs = await import('fs')
const target = path.join(__dirname, 'seed.sql')
fs.writeFileSync(target, out.join('\n'), 'utf8')
console.log(`已生成 ${target}（共 ${out.length} 行 SQL）`)
