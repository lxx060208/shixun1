import pool from './config.js'

const columns = [
  ['iotDevices', 'maintenanceTools', "JSON DEFAULT NULL COMMENT '设备固定维修工具名称数组'"],
  ['farmRecords', 'harvestQty', "DECIMAL(12,2) DEFAULT NULL COMMENT '采收工单产量（千克）'"],
  ['farmRecords', 'harvestBatchNo', "VARCHAR(64) DEFAULT NULL COMMENT '关联采收批次号'"],
  ['farmRecords', 'harvestProductId', "VARCHAR(32) DEFAULT NULL COMMENT '关联入库商品编码'"],
  ['farmHarvest', 'quantity', "DECIMAL(12,2) DEFAULT NULL COMMENT '未分级总产量（千克）'"],
  ['farmHarvest', 'orderNo', "VARCHAR(64) DEFAULT NULL COMMENT '来源农事工单号'"],
  ['deviceWorkOrders', 'reporterId', "BIGINT UNSIGNED DEFAULT NULL COMMENT '故障上报人账号ID'"],
  ['deviceWorkOrders', 'reporter', "VARCHAR(64) DEFAULT NULL COMMENT '故障上报人姓名'"],
  ['deviceWorkOrders', 'reportedAt', "DATETIME DEFAULT NULL COMMENT '故障上报时间'"],
  ['deviceWorkOrders', 'fixedTools', "JSON DEFAULT NULL COMMENT '该设备固定维修工具名称数组'"],
]

const rolePermissionAdditions = {
  manager: ['menu-iot-collection'],
  sales: ['menu-data-device'],
  agronomist: ['menu-data-device'],
}

async function main() {
  for (const [table, column, definition] of columns) {
    const [existing] = await pool.query(
      'SELECT 1 FROM information_schema.columns WHERE table_schema = DATABASE() AND table_name = ? AND column_name = ?',
      [table, column],
    )
    if (existing.length) continue
    await pool.query(`ALTER TABLE \`${table}\` ADD COLUMN \`${column}\` ${definition}`)
    console.log(`已添加 ${table}.${column}`)
  }
  for (const [roleCode, additions] of Object.entries(rolePermissionAdditions)) {
    const [rows] = await pool.query(
      'SELECT permissionKeys FROM rolePermissions WHERE roleCode = ?',
      [roleCode],
    )
    if (!rows.length) continue
    const existing = Array.isArray(rows[0].permissionKeys)
      ? rows[0].permissionKeys
      : JSON.parse(rows[0].permissionKeys || '[]')
    const merged = [...new Set([...existing, ...additions])]
    if (merged.length !== existing.length) {
      await pool.query('UPDATE rolePermissions SET permissionKeys = ? WHERE roleCode = ?', [
        JSON.stringify(merged),
        roleCode,
      ])
      console.log(`已更新 ${roleCode} 角色设备工单入口权限`)
    }
  }
  console.log('维修与采收工作流数据库迁移完成')
}

main()
  .catch((error) => {
    console.error('工作流数据库迁移失败：', error.message)
    process.exitCode = 1
  })
  .finally(() => pool.end())
