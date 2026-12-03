-- ============================================================
-- 智慧农业综合管理平台（SAMP）数据库建表脚本
-- 数据库：samp（在 MySQL-Front 中新建后执行本脚本）
-- 字符集：utf8mb4 / 引擎：InnoDB
-- 说明：
--   1) 表名/列名统一小驼峰，与前端 JSON 键一一对应，避免字段映射；
--   2) 多数表用 BIGINT UNSIGNED AUTO_INCREMENT 自增主键；
--      业务编码类主键（告警/工单/策略/文章等）用 VARCHAR；
--   3) 数组/对象字段用 JSON，金额/产量用 DECIMAL，时间用 DATETIME；
--   4) 逻辑外键以字段值匹配实现（无数据库级 FOREIGN KEY 约束），
--      与《数据库设计报告》5.2 节约定一致。
-- ============================================================

SET NAMES utf8mb4;
SET FOREIGN_KEY_CHECKS = 0;

-- 若已存在同名数据库可先删除重建（MySQL-Front 中建议手动新建 samp 后执行）
-- DROP DATABASE IF EXISTS samp;
-- CREATE DATABASE samp DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
-- USE samp;

-- ============================================================
-- 一、用户与权限域（7 张表）
-- ============================================================

-- 用户表
CREATE TABLE IF NOT EXISTS users (
  id                  BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  username            VARCHAR(64)  NOT NULL COMMENT '登录账号（忽略大小写唯一）',
  name                VARCHAR(64)  NOT NULL COMMENT '姓名',
  phone               VARCHAR(20)  DEFAULT NULL COMMENT '手机号',
  email               VARCHAR(128) DEFAULT NULL COMMENT '邮箱',
  roleCode            VARCHAR(32)  NOT NULL COMMENT '角色编码（逻辑参照 roles.code）',
  department          VARCHAR(64)  DEFAULT NULL COMMENT '部门',
  position            VARCHAR(64)  DEFAULT NULL COMMENT '岗位',
  status              TINYINT      NOT NULL DEFAULT 1 COMMENT '状态 1启用/0停用',
  password            VARCHAR(255) NOT NULL COMMENT 'bcrypt 密码哈希',
  avatar              MEDIUMTEXT   NULL COMMENT '头像地址或 Base64 图片数据',
  failedAttempts      INT          NOT NULL DEFAULT 0 COMMENT '连续登录失败次数',
  lockedUntil         DATETIME     DEFAULT NULL COMMENT '账户锁定截止时间',
  passwordChangedAt   DATETIME     DEFAULT NULL COMMENT '改密时间（早于该时间的旧令牌失效）',
  mustChangePassword  TINYINT      NOT NULL DEFAULT 0 COMMENT '是否强制改密',
  createTime          DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_users_username (username),
  KEY idx_users_roleCode (roleCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='用户表';

-- 兼容已建库：头像可能是 Base64 图片，255 字符不足以存储
ALTER TABLE users
  MODIFY COLUMN avatar MEDIUMTEXT NULL COMMENT '头像地址或 Base64 图片数据';

-- 角色表
CREATE TABLE IF NOT EXISTS roles (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  code        VARCHAR(32)  NOT NULL COMMENT '角色编码 admin/manager/operator/sales/agronomist',
  name        VARCHAR(64)  NOT NULL COMMENT '角色名称',
  description VARCHAR(255) DEFAULT NULL COMMENT '职责说明',
  createTime  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_roles_code (code)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色表';

-- 租户表
CREATE TABLE IF NOT EXISTS tenants (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  code         VARCHAR(32)  NOT NULL COMMENT '租户编码（忽略大小写唯一）',
  name         VARCHAR(128) NOT NULL COMMENT '园区名称',
  contact      VARCHAR(64)  DEFAULT NULL COMMENT '联系人',
  phone        VARCHAR(20)  DEFAULT NULL COMMENT '联系电话',
  userQuota    INT          DEFAULT 0 COMMENT '用户数配额',
  storageQuota INT          DEFAULT 0 COMMENT '存储配额',
  plotQuota    INT          DEFAULT 0 COMMENT '地块数配额',
  expireTime   DATE         DEFAULT NULL COMMENT '到期时间',
  status       TINYINT      NOT NULL DEFAULT 1 COMMENT '状态 1启用/0停用',
  createTime   DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP COMMENT '创建时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_tenants_code (code),
  KEY idx_tenants_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='租户表';

-- 角色权限表
CREATE TABLE IF NOT EXISTS rolePermissions (
  roleCode       VARCHAR(32) NOT NULL COMMENT '角色编码（逻辑参照 roles.code，一对一）',
  permissionKeys JSON        NOT NULL COMMENT '权限点 key 数组',
  PRIMARY KEY (roleCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='角色权限表';

-- 通知设置表（单行）
CREATE TABLE IF NOT EXISTS notifications (
  id           TINYINT   NOT NULL DEFAULT 1 COMMENT '固定主键（单行）',
  inSite       TINYINT   NOT NULL DEFAULT 1 COMMENT '站内消息',
  sms          TINYINT   NOT NULL DEFAULT 1 COMMENT '短信',
  wechat       TINYINT   NOT NULL DEFAULT 0 COMMENT '微信',
  email        TINYINT   NOT NULL DEFAULT 1 COMMENT '邮件',
  quietEnabled TINYINT   NOT NULL DEFAULT 0 COMMENT '免打扰开关',
  quietStart   VARCHAR(8) DEFAULT NULL COMMENT '免打扰开始时间 HH:mm:ss',
  quietEnd     VARCHAR(8) DEFAULT NULL COMMENT '免打扰结束时间 HH:mm:ss',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='通知设置表';

-- 登录日志表
CREATE TABLE IF NOT EXISTS loginLogs (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  username VARCHAR(64)  DEFAULT NULL COMMENT '账号',
  name     VARCHAR(64)  DEFAULT NULL COMMENT '姓名',
  ip       VARCHAR(64)  DEFAULT NULL COMMENT '登录IP',
  location VARCHAR(128) DEFAULT NULL COMMENT '登录地点',
  browser  VARCHAR(64)  DEFAULT NULL COMMENT '浏览器',
  os       VARCHAR(64)  DEFAULT NULL COMMENT '操作系统',
  status   TINYINT      DEFAULT 0 COMMENT '登录状态 1成功/0失败',
  time     DATETIME     DEFAULT NULL COMMENT '登录时间',
  PRIMARY KEY (id),
  KEY idx_loginLogs_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='登录日志表';

-- 操作日志表
CREATE TABLE IF NOT EXISTS operationLogs (
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  username  VARCHAR(64)  DEFAULT NULL COMMENT '操作人账号',
  name      VARCHAR(64)  DEFAULT NULL COMMENT '操作人姓名',
  module    VARCHAR(64)  DEFAULT NULL COMMENT '操作模块',
  operation VARCHAR(64)  DEFAULT NULL COMMENT '操作动作',
  content   VARCHAR(500) DEFAULT NULL COMMENT '操作内容',
  ip        VARCHAR(64)  DEFAULT NULL COMMENT '操作IP',
  time      DATETIME     DEFAULT NULL COMMENT '操作时间',
  PRIMARY KEY (id),
  KEY idx_operationLogs_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='操作日志表';

-- ============================================================
-- 二、物联网感知与远程控制域（8 张表）
-- ============================================================

-- 物联网设备表
CREATE TABLE IF NOT EXISTS iotDevices (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  name       VARCHAR(128) NOT NULL COMMENT '设备名称',
  type       VARCHAR(32)  NOT NULL COMMENT '设备类型编码 air/soil/water/weather/camera',
  typeName   VARCHAR(64)  DEFAULT NULL COMMENT '类型名称',
  location   VARCHAR(128) DEFAULT NULL COMMENT '安装位置',
  park       VARCHAR(128) NOT NULL COMMENT '所属园区（逻辑参照 tenants.name）',
  frequency  INT          DEFAULT NULL COMMENT '采集频率（秒）',
  status     VARCHAR(16)   NOT NULL DEFAULT 'online' COMMENT '设备状态 online/offline/fault/maintenance',
  lastOnline DATETIME     DEFAULT NULL COMMENT '最后在线时间',
  PRIMARY KEY (id),
  KEY idx_iotDevices_park (park)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='物联网设备表';

-- 控制设备组表（只读）
CREATE TABLE IF NOT EXISTS controlDeviceGroups (
  park    VARCHAR(128) NOT NULL COMMENT '园区名称（主键）',
  devices JSON         DEFAULT NULL COMMENT '设备数组',
  PRIMARY KEY (park)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='控制设备组表（只读）';

-- 联动策略表
CREATE TABLE IF NOT EXISTS linkageStrategies (
  id          VARCHAR(32)  NOT NULL COMMENT '策略主键（LS-xxx）',
  name        VARCHAR(128) DEFAULT NULL COMMENT '策略名称',
  target      VARCHAR(128) DEFAULT NULL COMMENT '目标设备',
  enabled     TINYINT      NOT NULL DEFAULT 1 COMMENT '是否启用',
  logic       VARCHAR(16)  DEFAULT NULL COMMENT '条件逻辑 AND/OR/定时',
  conditions  JSON         DEFAULT NULL COMMENT '触发条件数组',
  action      VARCHAR(255) DEFAULT NULL COMMENT '执行动作',
  lastTrigger VARCHAR(32)  DEFAULT NULL COMMENT '上次触发时间',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='联动策略表';

-- 场景模板表
CREATE TABLE IF NOT EXISTS sceneTemplates (
  id          VARCHAR(32)  NOT NULL COMMENT '模板主键（ST-xx）',
  name        VARCHAR(128) DEFAULT NULL COMMENT '模板名称',
  description VARCHAR(255) DEFAULT NULL COMMENT '说明',
  devices     VARCHAR(255) DEFAULT NULL COMMENT '设备列表',
  enabled     TINYINT      NOT NULL DEFAULT 0 COMMENT '是否启用',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='场景模板表';

-- 控制分组表
CREATE TABLE IF NOT EXISTS controlGroups (
  id          VARCHAR(32)  NOT NULL COMMENT '分组主键（CG-xx）',
  name        VARCHAR(128) DEFAULT NULL COMMENT '分组名称',
  type        VARCHAR(16)  DEFAULT NULL COMMENT '分组类型',
  deviceCount INT          DEFAULT 0 COMMENT '设备数量',
  locked      TINYINT      NOT NULL DEFAULT 0 COMMENT '是否锁定',
  lockReason  VARCHAR(255) DEFAULT NULL COMMENT '锁定原因',
  devices     JSON         DEFAULT NULL COMMENT '设备数组',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='控制分组表';

-- 肥料配方表
CREATE TABLE IF NOT EXISTS fertilizerFormulas (
  id    VARCHAR(32)   NOT NULL COMMENT '配方主键（FF-xx）',
  name  VARCHAR(128)  DEFAULT NULL COMMENT '配方名称',
  crop  VARCHAR(64)   DEFAULT NULL COMMENT '适用作物',
  stage VARCHAR(64)   DEFAULT NULL COMMENT '生育期',
  n     DECIMAL(10,2) DEFAULT NULL COMMENT '氮',
  p     DECIMAL(10,2) DEFAULT NULL COMMENT '磷',
  k     DECIMAL(10,2) DEFAULT NULL COMMENT '钾',
  ec    DECIMAL(10,2) DEFAULT NULL COMMENT 'EC值',
  ph    DECIMAL(10,2) DEFAULT NULL COMMENT 'pH值',
  `usage` VARCHAR(128) DEFAULT NULL COMMENT '用法/适用地块',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='肥料配方表';

-- 施肥机表
CREATE TABLE IF NOT EXISTS fertilizerMachines (
  id             VARCHAR(32)   NOT NULL COMMENT '施肥机主键',
  name           VARCHAR(128)  DEFAULT NULL COMMENT '设备名称',
  location       VARCHAR(128)  DEFAULT NULL COMMENT '位置',
  status         VARCHAR(16)   DEFAULT NULL COMMENT '状态 running/stopped',
  mode           VARCHAR(16)   DEFAULT NULL COMMENT '运行模式',
  currentFormula VARCHAR(128)  DEFAULT NULL COMMENT '当前配方（配方名）',
  flowRate       DECIMAL(10,2) DEFAULT 0 COMMENT '流量',
  tankLevel      INT           DEFAULT 0 COMMENT '液位',
  todayWater     DECIMAL(10,2) DEFAULT 0 COMMENT '今日用水量',
  todayFertilizer DECIMAL(10,2) DEFAULT 0 COMMENT '今日用肥量',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='施肥机表';

-- 控制日志表
CREATE TABLE IF NOT EXISTS controlLogs (
  id       BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  operator VARCHAR(64)  DEFAULT NULL COMMENT '操作人',
  role     VARCHAR(32)  DEFAULT NULL COMMENT '角色',
  device   VARCHAR(128) DEFAULT NULL COMMENT '设备',
  action   VARCHAR(255) DEFAULT NULL COMMENT '动作',
  channel  VARCHAR(32)  DEFAULT NULL COMMENT '控制渠道',
  result   VARCHAR(64)  DEFAULT NULL COMMENT '结果',
  time     DATETIME     DEFAULT NULL COMMENT '时间',
  PRIMARY KEY (id),
  KEY idx_controlLogs_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='控制日志表';

-- ============================================================
-- 三、数据展示与园区概览域（5 张表，只读）
-- ============================================================

-- 园区概览表（只读）
CREATE TABLE IF NOT EXISTS parkSummaries (
  name  VARCHAR(128)  NOT NULL COMMENT '园区名称（主键，关联 tenants.name）',
  area  DECIMAL(10,2) DEFAULT NULL COMMENT '面积（亩）',
  yield DECIMAL(10,2) DEFAULT NULL COMMENT '产量（吨）',
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='园区概览表（只读）';

-- GIS 园区表（只读）
CREATE TABLE IF NOT EXISTS gisParks (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  name        VARCHAR(128) DEFAULT NULL COMMENT '园区名称',
  plots       JSON         DEFAULT NULL COMMENT '地块数组',
  greenhouses JSON         DEFAULT NULL COMMENT '大棚数组',
  sensors     JSON         DEFAULT NULL COMMENT '传感器数组',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='GIS园区表（只读）';

-- 园区能耗表（只读）
CREATE TABLE IF NOT EXISTS utilityByPark (
  name        VARCHAR(128)  NOT NULL COMMENT '园区名称（主键）',
  water       DECIMAL(10,2) DEFAULT NULL COMMENT '用水量',
  electricity DECIMAL(10,2) DEFAULT NULL COMMENT '用电量',
  PRIMARY KEY (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='园区能耗表（只读）';

-- 告警统计表（只读，单行）
CREATE TABLE IF NOT EXISTS alarmStatisticsSummary (
  id                INT          NOT NULL DEFAULT 1 COMMENT '固定主键（单行）',
  total14d          INT          DEFAULT 0 COMMENT '近14日告警总数',
  today             INT          DEFAULT 0 COMMENT '今日告警数',
  severeToday       INT          DEFAULT 0 COMMENT '今日严重数',
  pendingToday      INT          DEFAULT 0 COMMENT '今日待处置数',
  monthTotal        INT          DEFAULT 0 COMMENT '本月总数',
  severeMonth       INT          DEFAULT 0 COMMENT '本月严重数',
  avgHandleMinutes  INT          DEFAULT 0 COMMENT '平均处理时长（分钟）',
  timelyRate        DECIMAL(6,2) DEFAULT 0 COMMENT '及时率',
  archiveRate       DECIMAL(6,2) DEFAULT 0 COMMENT '归档率',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='告警统计表（只读）';

-- 实时指标表（只读，单行）
CREATE TABLE IF NOT EXISTS realtimeMetrics (
  id    INT  NOT NULL DEFAULT 1 COMMENT '固定主键（单行）',
  air   JSON DEFAULT NULL COMMENT '空气指标数组',
  soil  JSON DEFAULT NULL COMMENT '土壤指标数组',
  water JSON DEFAULT NULL COMMENT '水质指标数组',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='实时指标表（只读）';

-- ============================================================
-- 四、告警管理域（3 张表）
-- ============================================================

-- 告警规则表
CREATE TABLE IF NOT EXISTS alarmRules (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  name            VARCHAR(128) NOT NULL COMMENT '规则名称（唯一）',
  target          VARCHAR(128) DEFAULT NULL COMMENT '监控对象',
  metric          VARCHAR(64)  DEFAULT NULL COMMENT '指标',
  operator        VARCHAR(16)  DEFAULT NULL COMMENT '运算符',
  threshold       VARCHAR(32)  DEFAULT NULL COMMENT '阈值',
  unit            VARCHAR(16)  DEFAULT NULL COMMENT '单位',
  duration        INT          DEFAULT NULL COMMENT '持续时间（分钟）',
  level           VARCHAR(16)  DEFAULT NULL COMMENT '告警级别',
  notify          JSON         DEFAULT NULL COMMENT '通知渠道数组',
  scope           VARCHAR(128) DEFAULT NULL COMMENT '适用范围',
  enabled         TINYINT      NOT NULL DEFAULT 1 COMMENT '是否启用',
  creator         VARCHAR(64)  DEFAULT NULL COMMENT '创建人',
  createTime      DATETIME     DEFAULT NULL COMMENT '创建时间',
  lastTriggerTime DATETIME     DEFAULT NULL COMMENT '上次触发时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_alarmRules_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='告警规则表';

-- 实时告警表
CREATE TABLE IF NOT EXISTS alarmRealtimeList (
  id          VARCHAR(32)  NOT NULL COMMENT '告警主键（A2026xxxxxx）',
  device      VARCHAR(128) DEFAULT NULL COMMENT '设备',
  park        VARCHAR(128) DEFAULT NULL COMMENT '园区（逻辑参照 tenants.name）',
  plot        VARCHAR(64)  DEFAULT NULL COMMENT '地块',
  source      VARCHAR(64)  DEFAULT NULL COMMENT '告警来源',
  type        VARCHAR(64)  DEFAULT NULL COMMENT '告警类型',
  level       VARCHAR(16)  DEFAULT NULL COMMENT '级别',
  value       VARCHAR(64)  DEFAULT NULL COMMENT '当前值',
  threshold   VARCHAR(64)  DEFAULT NULL COMMENT '阈值',
  time        DATETIME     DEFAULT NULL COMMENT '发生时间',
  status      VARCHAR(16)  DEFAULT NULL COMMENT '状态 待处置/已确认/已处置/已归档',
  ruleName    VARCHAR(128) DEFAULT NULL COMMENT '规则名称',
  `desc`      VARCHAR(500) DEFAULT NULL COMMENT '告警描述',
  confirmedBy VARCHAR(64)  DEFAULT NULL COMMENT '确认人',
  confirmedAt DATETIME     DEFAULT NULL COMMENT '确认时间',
  handledBy   VARCHAR(64)  DEFAULT NULL COMMENT '处置人',
  handledAt   DATETIME     DEFAULT NULL COMMENT '处置时间',
  handleNote  VARCHAR(255) DEFAULT NULL COMMENT '处理备注',
  archivedBy  VARCHAR(64)  DEFAULT NULL COMMENT '归档人',
  archivedAt  DATETIME     DEFAULT NULL COMMENT '归档时间',
  PRIMARY KEY (id),
  KEY idx_alarmRealtime_status_time (status, time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='实时告警表';

-- 历史告警表（只读）
CREATE TABLE IF NOT EXISTS alarmHistoryList (
  id          VARCHAR(32)  NOT NULL COMMENT '告警主键',
  device      VARCHAR(128) DEFAULT NULL COMMENT '设备',
  park        VARCHAR(128) DEFAULT NULL COMMENT '园区',
  plot        VARCHAR(64)  DEFAULT NULL COMMENT '地块',
  source      VARCHAR(64)  DEFAULT NULL COMMENT '来源',
  type        VARCHAR(64)  DEFAULT NULL COMMENT '类型',
  level       VARCHAR(16)  DEFAULT NULL COMMENT '级别',
  value       VARCHAR(64)  DEFAULT NULL COMMENT '告警值',
  threshold   VARCHAR(64)  DEFAULT NULL COMMENT '阈值',
  time        DATETIME     DEFAULT NULL COMMENT '告警时间',
  status      VARCHAR(16)  DEFAULT NULL COMMENT '状态',
  handler     VARCHAR(64)  DEFAULT NULL COMMENT '处理人',
  durationMin INT          DEFAULT 0 COMMENT '处理时长（分钟）',
  PRIMARY KEY (id),
  KEY idx_alarmHistory_time (time)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='历史告警表（只读）';

-- ============================================================
-- 五、生产农事管理域（10 张表）
-- ============================================================

-- 地块表
CREATE TABLE IF NOT EXISTS farmPlots (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  plotCode    VARCHAR(32)  NOT NULL COMMENT '地块编码（业务主键，唯一）',
  name        VARCHAR(128) DEFAULT NULL COMMENT '地块名称',
  area        DECIMAL(10,2) DEFAULT NULL COMMENT '面积（亩）',
  crop        VARCHAR(64)  DEFAULT NULL COMMENT '作物',
  location    VARCHAR(128) DEFAULT NULL COMMENT '所在园区（逻辑参照 tenants.name）',
  soilType    VARCHAR(64)  DEFAULT NULL COMMENT '土壤类型',
  owner       VARCHAR(64)  DEFAULT NULL COMMENT '负责人',
  coverImage  VARCHAR(255) DEFAULT NULL COMMENT '封面图',
  status      TINYINT      NOT NULL DEFAULT 1 COMMENT '状态',
  createTime  DATETIME     DEFAULT NULL COMMENT '创建时间',
  updateTime  DATETIME     DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_farmPlots_plotCode (plotCode)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='地块表';

-- 农户表（只读）
CREATE TABLE IF NOT EXISTS farmers (
  id        BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  name      VARCHAR(64)  DEFAULT NULL COMMENT '姓名',
  park      VARCHAR(128) DEFAULT NULL COMMENT '所属园区',
  specialty VARCHAR(64)  DEFAULT NULL COMMENT '专业',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农户表（只读）';

-- 种植计划表
CREATE TABLE IF NOT EXISTS farmPlans (
  id              BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  planName        VARCHAR(128) DEFAULT NULL COMMENT '计划名称',
  plot            VARCHAR(128) DEFAULT NULL COMMENT '地块（逻辑参照 farmPlots.name）',
  crop            VARCHAR(64)  DEFAULT NULL COMMENT '作物',
  operationType   VARCHAR(64)  DEFAULT NULL COMMENT '作业类型',
  startDate       DATE         DEFAULT NULL COMMENT '开始日期',
  endDate         DATE         DEFAULT NULL COMMENT '结束日期',
  executor        VARCHAR(64)  DEFAULT NULL COMMENT '执行人',
  status          VARCHAR(16)  DEFAULT NULL COMMENT '状态',
  createTime      DATETIME     DEFAULT NULL COMMENT '创建时间',
  updateTime      DATETIME     DEFAULT NULL COMMENT '更新时间',
  orderNo         VARCHAR(64)  DEFAULT NULL COMMENT '关联工单号',
  workOrderId     BIGINT       DEFAULT NULL COMMENT '关联工单id',
  workOrderStatus VARCHAR(16)  DEFAULT NULL COMMENT '关联工单状态',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='种植计划表';

-- 农事工单表
CREATE TABLE IF NOT EXISTS farmWorkOrders (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  orderNo    VARCHAR(64)  NOT NULL COMMENT '工单号（唯一）',
  title      VARCHAR(128) DEFAULT NULL COMMENT '标题',
  plot       VARCHAR(128) DEFAULT NULL COMMENT '地块',
  taskType   VARCHAR(64)  DEFAULT NULL COMMENT '任务类型',
  assignee   VARCHAR(64)  DEFAULT NULL COMMENT '指派人',
  deadline   VARCHAR(64)  DEFAULT NULL COMMENT '截止时间',
  status     VARCHAR(16)  DEFAULT NULL COMMENT '工单状态',
  createTime DATETIME     DEFAULT NULL COMMENT '创建时间',
  updateTime DATETIME     DEFAULT NULL COMMENT '更新时间',
  planId     BIGINT       DEFAULT NULL COMMENT '关联种植计划id',
  PRIMARY KEY (id),
  UNIQUE KEY uk_farmWorkOrders_orderNo (orderNo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农事工单表';

-- 农事执行记录表
CREATE TABLE IF NOT EXISTS farmRecords (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  orderNo    VARCHAR(64)   DEFAULT NULL COMMENT '工单号（逻辑参照 farmWorkOrders.orderNo）',
  plot       VARCHAR(128)  DEFAULT NULL COMMENT '地块',
  taskType   VARCHAR(64)   DEFAULT NULL COMMENT '任务类型',
  worker     VARCHAR(64)   DEFAULT NULL COMMENT '执行人',
  workHours  DECIMAL(6,1)  DEFAULT 0 COMMENT '工时',
  materials  VARCHAR(500)  DEFAULT NULL COMMENT '使用农资（描述文本）',
  consumed   JSON          DEFAULT NULL COMMENT '消耗物料明细数组（运行时）',
  harvestQty DECIMAL(12,2) DEFAULT NULL COMMENT '采收工单产量（千克）',
  harvestBatchNo VARCHAR(64) DEFAULT NULL COMMENT '关联采收批次号',
  harvestProductId VARCHAR(32) DEFAULT NULL COMMENT '关联入库商品编码',
  images     JSON          DEFAULT NULL COMMENT '现场图片数组',
  remark     VARCHAR(255)  DEFAULT NULL COMMENT '备注',
  recordTime DATETIME      DEFAULT NULL COMMENT '记录时间',
  createTime DATETIME      DEFAULT NULL COMMENT '创建时间',
  updateTime DATETIME      DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  KEY idx_farmRecords_orderNo (orderNo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农事执行记录表';

-- 农事消息表
CREATE TABLE IF NOT EXISTS farmWorkMessages (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  recipient  VARCHAR(64)  DEFAULT NULL COMMENT '接收人',
  type       VARCHAR(32)  DEFAULT NULL COMMENT '消息类型',
  title      VARCHAR(128) DEFAULT NULL COMMENT '标题',
  content    VARCHAR(500) DEFAULT NULL COMMENT '内容',
  route      VARCHAR(128) DEFAULT NULL COMMENT '跳转路由',
  `read`     TINYINT      NOT NULL DEFAULT 0 COMMENT '是否已读',
  createTime DATETIME     DEFAULT NULL COMMENT '创建时间',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农事消息表';

-- 农资表
CREATE TABLE IF NOT EXISTS farmMaterials (
  id         BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  name       VARCHAR(128)  NOT NULL COMMENT '农资名称（唯一）',
  category   VARCHAR(32)   DEFAULT NULL COMMENT '分类',
  spec       VARCHAR(64)   DEFAULT NULL COMMENT '规格',
  unit       VARCHAR(16)   DEFAULT NULL COMMENT '单位',
  stock      DECIMAL(10,2) DEFAULT 0 COMMENT '库存',
  threshold  DECIMAL(10,2) DEFAULT 0 COMMENT '预警阈值',
  location   VARCHAR(64)   DEFAULT NULL COMMENT '存放位置',
  createTime DATETIME      DEFAULT NULL COMMENT '创建时间',
  updateTime DATETIME      DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_farmMaterials_name (name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农资表';

-- 农资采购表
CREATE TABLE IF NOT EXISTS farmPurchases (
  id           BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  purchaseNo   VARCHAR(64)   NOT NULL COMMENT '采购单号（唯一）',
  material     VARCHAR(128)  DEFAULT NULL COMMENT '农资（逻辑参照 farmMaterials.name）',
  supplier     VARCHAR(128)  DEFAULT NULL COMMENT '供应商',
  quantity     DECIMAL(10,2) DEFAULT 0 COMMENT '数量',
  unit         VARCHAR(16)   DEFAULT NULL COMMENT '单位',
  unitPrice    DECIMAL(10,2) DEFAULT 0 COMMENT '单价',
  amount       DECIMAL(12,2) DEFAULT 0 COMMENT '金额',
  purchaser    VARCHAR(64)   DEFAULT NULL COMMENT '采购人',
  purchaseTime DATETIME      DEFAULT NULL COMMENT '采购时间',
  createTime   DATETIME      DEFAULT NULL COMMENT '创建时间',
  updateTime   DATETIME      DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_farmPurchases_purchaseNo (purchaseNo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农资采购表';

-- 采收批次表
CREATE TABLE IF NOT EXISTS farmHarvest (
  id          BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  batchNo     VARCHAR(64)   NOT NULL COMMENT '批次号（唯一）',
  plot        VARCHAR(128)  DEFAULT NULL COMMENT '地块',
  crop        VARCHAR(64)   DEFAULT NULL COMMENT '作物',
  harvestDate DATE          DEFAULT NULL COMMENT '采收日期',
  gradeA      DECIMAL(12,2) DEFAULT 0 COMMENT 'A级产量',
  gradeB      DECIMAL(12,2) DEFAULT 0 COMMENT 'B级产量',
  gradeC      DECIMAL(12,2) DEFAULT 0 COMMENT 'C级产量',
  quantity    DECIMAL(12,2) DEFAULT NULL COMMENT '未分级总产量（千克）',
  orderNo     VARCHAR(64)   DEFAULT NULL COMMENT '来源农事工单号',
  createTime  DATETIME      DEFAULT NULL COMMENT '创建时间',
  updateTime  DATETIME      DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  UNIQUE KEY uk_farmHarvest_batchNo (batchNo)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='采收批次表';

-- 设备工单表
CREATE TABLE IF NOT EXISTS deviceWorkOrders (
  id          VARCHAR(32)  NOT NULL COMMENT '工单主键（WOyyyyMMddxxx）',
  device      VARCHAR(128) DEFAULT NULL COMMENT '设备',
  deviceCode  VARCHAR(64)  DEFAULT NULL COMMENT '设备编号',
  type        VARCHAR(32)  DEFAULT NULL COMMENT '工单类型',
  park        VARCHAR(128) DEFAULT NULL COMMENT '园区',
  location    VARCHAR(128) DEFAULT NULL COMMENT '位置',
  priority    VARCHAR(16)  DEFAULT NULL COMMENT '优先级',
  description VARCHAR(500) DEFAULT NULL COMMENT '问题描述',
  reporterId  BIGINT UNSIGNED DEFAULT NULL COMMENT '故障上报人账号ID',
  reporter    VARCHAR(64)  DEFAULT NULL COMMENT '故障上报人姓名',
  reportedAt  DATETIME     DEFAULT NULL COMMENT '故障上报时间',
  assignee    VARCHAR(64)  DEFAULT NULL COMMENT '指派人',
  progress    INT          DEFAULT 0 COMMENT '进度',
  status      VARCHAR(16)  DEFAULT NULL COMMENT '状态',
  createTime  DATETIME     DEFAULT NULL COMMENT '创建时间',
  deadline    VARCHAR(32)  DEFAULT NULL COMMENT '截止时间',
  startTime   DATETIME     DEFAULT NULL COMMENT '开始时间',
  finishTime  DATETIME     DEFAULT NULL COMMENT '完成时间',
  consumed    JSON         DEFAULT NULL COMMENT '消耗物料数组',
  fixedTools  JSON         DEFAULT NULL COMMENT '按设备类型自动推荐的维修工具名称数组',
  logs        JSON         DEFAULT NULL COMMENT '处理日志数组',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='设备工单表';

-- ============================================================
-- 六、产销订单管理域（4 张表）
-- ============================================================

-- 农产品表
CREATE TABLE IF NOT EXISTS salesProducts (
  id          VARCHAR(32)   NOT NULL COMMENT '商品主键（Pxxx）',
  name        VARCHAR(128)  DEFAULT NULL COMMENT '商品名称',
  category    VARCHAR(32)   DEFAULT NULL COMMENT '分类',
  variety     VARCHAR(64)   DEFAULT NULL COMMENT '品种',
  grade       VARCHAR(16)   DEFAULT NULL COMMENT '等级',
  spec        VARCHAR(64)   DEFAULT NULL COMMENT '规格',
  unit        VARCHAR(16)   DEFAULT NULL COMMENT '计价单位',
  price       DECIMAL(10,2) DEFAULT 0 COMMENT '单价',
  stock       DECIMAL(10,2) DEFAULT 0 COMMENT '库存',
  park        VARCHAR(128)  DEFAULT NULL COMMENT '园区（逻辑参照 tenants.name）',
  plotCode    VARCHAR(32)   DEFAULT NULL COMMENT '种植地块（逻辑参照 farmPlots.plotCode）',
  crop        VARCHAR(64)   DEFAULT NULL COMMENT '作物',
  status      VARCHAR(16)   DEFAULT NULL COMMENT '上架状态 上架/下架',
  image       VARCHAR(255)  DEFAULT NULL COMMENT '图片',
  description VARCHAR(500)  DEFAULT NULL COMMENT '描述',
  updateTime  DATETIME      DEFAULT NULL COMMENT '更新时间',
  PRIMARY KEY (id),
  KEY idx_salesProducts_park (park)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='农产品表';

ALTER TABLE salesProducts
  MODIFY COLUMN image MEDIUMTEXT DEFAULT NULL COMMENT '产品图片或 Base64 图片数据';

-- 客户表
CREATE TABLE IF NOT EXISTS salesCustomers (
  id         VARCHAR(32)  NOT NULL COMMENT '客户主键（Cxxx）',
  name       VARCHAR(128) DEFAULT NULL COMMENT '客户名称',
  type       VARCHAR(16)  DEFAULT NULL COMMENT '客户类型',
  contact    VARCHAR(64)  DEFAULT NULL COMMENT '联系人',
  phone      VARCHAR(20)  DEFAULT NULL COMMENT '电话',
  level      VARCHAR(8)   DEFAULT NULL COMMENT '客户等级',
  address    VARCHAR(255) DEFAULT NULL COMMENT '地址',
  remark     VARCHAR(255) DEFAULT NULL COMMENT '备注',
  createTime DATETIME     DEFAULT NULL COMMENT '创建时间',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='客户表';

-- 订单表（含客户/商品快照的宽表，与前端逻辑一致）
CREATE TABLE IF NOT EXISTS salesOrders (
  id               BIGINT UNSIGNED NOT NULL AUTO_INCREMENT COMMENT '内部主键',
  orderNo          VARCHAR(64)   NOT NULL COMMENT '订单号（唯一）',
  customerId       VARCHAR(32)   DEFAULT NULL COMMENT '客户编码（逻辑参照 salesCustomers.id）',
  customer         VARCHAR(128)  DEFAULT NULL COMMENT '客户名称（快照）',
  customerLevel    VARCHAR(8)    DEFAULT NULL COMMENT '客户等级（快照）',
  productId        VARCHAR(32)   DEFAULT NULL COMMENT '商品编码（逻辑参照 salesProducts.id）',
  product          VARCHAR(128)  DEFAULT NULL COMMENT '商品名称（快照）',
  productSpec      VARCHAR(64)   DEFAULT NULL COMMENT '商品规格（快照）',
  unit             VARCHAR(16)   DEFAULT NULL COMMENT '单位（快照）',
  unitPrice        DECIMAL(10,2) DEFAULT 0 COMMENT '单价',
  qty              DECIMAL(10,2) DEFAULT 0 COMMENT '数量',
  amount           DECIMAL(12,2) DEFAULT 0 COMMENT '金额 = 单价×数量',
  park             VARCHAR(128)  DEFAULT NULL COMMENT '园区（快照）',
  plotCode         VARCHAR(32)   DEFAULT NULL COMMENT '地块编码（快照）',
  plot             VARCHAR(128)  DEFAULT NULL COMMENT '地块（快照）',
  crop             VARCHAR(64)   DEFAULT NULL COMMENT '作物（快照）',
  plotOwner        VARCHAR(64)   DEFAULT NULL COMMENT '地块负责人（快照）',
  batchNo          VARCHAR(64)   DEFAULT NULL COMMENT '采收批次（快照）',
  status           VARCHAR(16)   DEFAULT NULL COMMENT '订单状态 待支付/待发货/已发货/待确认收货/已完成',
  createTime       DATETIME      DEFAULT NULL COMMENT '创建时间',
  payTime          DATETIME      DEFAULT NULL COMMENT '支付时间',
  paymentMethod    VARCHAR(32)   DEFAULT NULL COMMENT '线下收款方式',
  paymentReference VARCHAR(128)  DEFAULT NULL COMMENT '银行流水号或收据编号',
  paidBy           VARCHAR(128)  DEFAULT NULL COMMENT '付款客户名称快照',
  paymentConfirmedBy VARCHAR(64) DEFAULT NULL COMMENT '收款核实人',
  shipTime         DATETIME      DEFAULT NULL COMMENT '发货时间',
  arrivalTime      DATETIME      DEFAULT NULL COMMENT '到货登记时间',
  arrivalMarkedBy  VARCHAR(64)   DEFAULT NULL COMMENT '到货核实人',
  finishTime       DATETIME      DEFAULT NULL COMMENT '完成时间',
  receivedBy       VARCHAR(64)   DEFAULT NULL COMMENT '实际收货人',
  receiptConfirmedBy VARCHAR(64) DEFAULT NULL COMMENT '收货确认记录人',
  receiptRemark    VARCHAR(255)  DEFAULT NULL COMMENT '收货验收备注',
  logisticsCompany VARCHAR(64)   DEFAULT NULL COMMENT '物流公司',
  logisticsNo      VARCHAR(64)   DEFAULT NULL COMMENT '运单号',
  remark           VARCHAR(255)  DEFAULT NULL COMMENT '备注',
  PRIMARY KEY (id),
  UNIQUE KEY uk_salesOrders_orderNo (orderNo),
  KEY idx_salesOrders_customer_product (customerId, productId)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='订单表';

-- 发货单表
CREATE TABLE IF NOT EXISTS salesShipments (
  id               VARCHAR(32)  NOT NULL COMMENT '发货单主键（SHxxxx）',
  orderId          BIGINT       DEFAULT NULL COMMENT '订单ID（逻辑参照 salesOrders.id）',
  orderNo          VARCHAR(64)  DEFAULT NULL COMMENT '订单号',
  customer         VARCHAR(128) DEFAULT NULL COMMENT '客户',
  product          VARCHAR(128) DEFAULT NULL COMMENT '商品',
  qty              DECIMAL(10,2) DEFAULT 0 COMMENT '数量',
  unit             VARCHAR(16)  DEFAULT NULL COMMENT '单位',
  logisticsCompany VARCHAR(64)  DEFAULT NULL COMMENT '物流公司',
  logisticsNo      VARCHAR(64)  DEFAULT NULL COMMENT '运单号',
  shipTime         DATETIME     DEFAULT NULL COMMENT '发货时间',
  status           VARCHAR(16)  DEFAULT NULL COMMENT '发货状态',
  receiver         VARCHAR(64)  DEFAULT NULL COMMENT '收货人',
  address          VARCHAR(255) DEFAULT NULL COMMENT '收货地址',
  arrivalTime      DATETIME     DEFAULT NULL COMMENT '人工核实到货时间',
  arrivalMarkedBy  VARCHAR(64)  DEFAULT NULL COMMENT '到货核实人',
  tracking         JSON         DEFAULT NULL COMMENT '物流轨迹数组',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='发货单表';

-- ============================================================
-- 七、农业知识与病虫害库域（4 张表）
-- ============================================================

-- 知识分类表
CREATE TABLE IF NOT EXISTS knowledgeCategories (
  id          VARCHAR(32)  NOT NULL COMMENT '分类主键（Kxx）',
  name        VARCHAR(128) DEFAULT NULL COMMENT '分类名称',
  description VARCHAR(255) DEFAULT NULL COMMENT '分类描述',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='知识分类表';

-- 专家表
CREATE TABLE IF NOT EXISTS knowledgeExperts (
  id           VARCHAR(32)  NOT NULL COMMENT '专家主键（Exxx）',
  name         VARCHAR(64)  DEFAULT NULL COMMENT '姓名',
  title        VARCHAR(64)  DEFAULT NULL COMMENT '职称',
  field        VARCHAR(64)  DEFAULT NULL COMMENT '研究领域',
  organization VARCHAR(128) DEFAULT NULL COMMENT '所在单位',
  years        INT          DEFAULT 0 COMMENT '从业年限',
  specialty    VARCHAR(128) DEFAULT NULL COMMENT '专长',
  intro        TEXT         DEFAULT NULL COMMENT '简介',
  phone        VARCHAR(20)  DEFAULT NULL COMMENT '电话',
  email        VARCHAR(128) DEFAULT NULL COMMENT '邮箱',
  status       VARCHAR(16)  DEFAULT NULL COMMENT '状态',
  joinTime     DATETIME     DEFAULT NULL COMMENT '入驻时间',
  avatar       VARCHAR(255) DEFAULT NULL COMMENT '头像',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='专家表';

-- 知识文章表
CREATE TABLE IF NOT EXISTS knowledgeArticles (
  id          VARCHAR(32)  NOT NULL COMMENT '文章主键（Axxx）',
  title       VARCHAR(255) DEFAULT NULL COMMENT '标题',
  category    VARCHAR(128) DEFAULT NULL COMMENT '分类（逻辑参照 knowledgeCategories.name）',
  expertId    VARCHAR(32)  DEFAULT NULL COMMENT '专家编码（逻辑参照 knowledgeExperts.id）',
  summary     VARCHAR(500) DEFAULT NULL COMMENT '摘要',
  content     TEXT         DEFAULT NULL COMMENT '正文',
  tags        JSON         DEFAULT NULL COMMENT '标签数组',
  publishTime DATETIME     DEFAULT NULL COMMENT '发布时间',
  views       INT          DEFAULT 0 COMMENT '浏览量',
  status      VARCHAR(16)  DEFAULT NULL COMMENT '状态 已发布/待审核/草稿',
  recommend   TINYINT      NOT NULL DEFAULT 0 COMMENT '是否推荐',
  auditRemark VARCHAR(255) DEFAULT NULL COMMENT '审核意见',
  author      VARCHAR(64)  DEFAULT NULL COMMENT '作者',
  PRIMARY KEY (id),
  KEY idx_knowledgeArticles_cat_expert (category, expertId, status)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='知识文章表';

-- 病虫害库表
CREATE TABLE IF NOT EXISTS pestLibrary (
  id       VARCHAR(32)  NOT NULL COMMENT '病虫害主键',
  name     VARCHAR(128) DEFAULT NULL COMMENT '病虫害名称',
  type     VARCHAR(16)  DEFAULT NULL COMMENT '类型 病害/虫害',
  alias    VARCHAR(128) DEFAULT NULL COMMENT '别名',
  crops    VARCHAR(255) DEFAULT NULL COMMENT '危害作物',
  severity VARCHAR(16)  DEFAULT NULL COMMENT '危害程度',
  feature  TEXT         DEFAULT NULL COMMENT '识别特征',
  symptom  TEXT         DEFAULT NULL COMMENT '症状',
  rule     TEXT         DEFAULT NULL COMMENT '发生规律',
  plan     JSON         DEFAULT NULL COMMENT '防治方案',
  PRIMARY KEY (id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci COMMENT='病虫害库表';

SET FOREIGN_KEY_CHECKS = 1;
