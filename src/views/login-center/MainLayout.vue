<script setup>
import { computed, ref, onMounted, onBeforeUnmount } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessageBox, ElMessage } from 'element-plus'
import { useAuthStore } from '@/stores/auth'
import { getMessagesApi, markMessagesReadApi } from '@/api'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()

const collapsed = ref(false)
const databaseUpdateKey = ref(0)

// 站内消息：工单指派等定向通知
const messages = ref([])
const msgVisible = ref(false)
const unreadCount = computed(() => messages.value.filter((m) => !m.read).length)

async function loadMessages() {
  try {
    const res = await getMessagesApi()
    messages.value = res.list
  } catch {
    messages.value = []
  }
}

async function markAllRead() {
  try {
    await markMessagesReadApi()
    await loadMessages()
  } catch { /* 忽略 */ }
}

async function openMessage(m) {
  if (!m.read) {
    m.read = true
    try {
      await markMessagesReadApi([m.id])
    } catch { /* 忽略 */ }
  }
  msgVisible.value = false
  if (m.route) router.push(m.route)
}

const menus = [
  { path: '/dashboard', title: '工作台', icon: 'HomeFilled', permission: 'menu-dashboard' },
  {
    title: '登录与个人中心',
    icon: 'User',
    permission: 'menu-profile',
    children: [
      { path: '/profile', title: '基本资料', icon: 'User', permission: 'menu-profile-info' },
      { path: '/profile/password', title: '修改密码', icon: 'Key', permission: 'menu-profile-pwd' },
      { path: '/profile/notifications', title: '消息通知设置', icon: 'Bell', permission: 'menu-profile-notify' },
    ],
  },
  {
    title: '数据展示',
    icon: 'DataAnalysis',
    permission: 'menu-data',
    children: [
      { path: '/data/overview', title: '平台数据总览', icon: 'DataAnalysis', permission: 'menu-data-overview' },
      { path: '/data/gis-map', title: 'GIS园区地图', icon: 'MapLocation', permission: 'menu-data-gis' },
      { path: '/data/realtime', title: '实时环境数据', icon: 'Odometer', permission: 'menu-data-realtime' },
      { path: '/data/water-fertilizer', title: '水肥与产量统计', icon: 'Pouring', permission: 'menu-data-water' },
      { path: '/data/device-dashboard', title: '设备运维大屏', icon: 'Monitor', permission: 'menu-data-device' },
      { path: '/data/alarm-farm', title: '告警与农事进度', icon: 'BellFilled', permission: 'menu-data-alarm-farm' },
    ],
  },
  {
    title: '系统管理',
    icon: 'Setting',
    permission: 'menu-system',
    children: [
      { path: '/system/users', title: '用户管理', icon: 'UserFilled', permission: 'menu-system-user' },
      { path: '/system/roles', title: '角色管理', icon: 'Avatar', permission: 'menu-system-role' },
      { path: '/system/permission', title: '角色权限配置', icon: 'Lock', permission: 'menu-system-role' },
      { path: '/system/logs', title: '日志审计', icon: 'Document', permission: 'menu-system-log' },
      { path: '/system/tenants', title: '租户管理', icon: 'OfficeBuilding', permission: 'menu-system-tenant' },
    ],
  },
  {
    title: '物联网环境监测',
    icon: 'Odometer',
    permission: 'menu-iot',
    children: [
      { path: '/iot-monitor/overview', title: '环境监测总览', icon: 'DataAnalysis', permission: 'menu-iot-overview' },
      { path: '/iot-monitor/weather', title: '气象监测', icon: 'MostlyCloudy', permission: 'menu-iot-weather' },
      { path: '/iot-monitor/soil', title: '土壤墒情监测', icon: 'Crop', permission: 'menu-iot-soil' },
      { path: '/iot-monitor/water', title: '水质监测', icon: 'Pouring', permission: 'menu-iot-water' },
      { path: '/iot-monitor/video', title: '视频监控', icon: 'VideoCamera', permission: 'menu-iot-video' },
      { path: '/iot-monitor/collection', title: '采集管理', icon: 'SetUp', permission: 'menu-iot-collection' },
    ],
  },
  {
    title: '远程智能控制',
    icon: 'Switch',
    permission: 'menu-control',
    children: [
      { path: '/control/manual', title: '设备手动控制台', icon: 'Switch', permission: 'menu-control-manual' },
      { path: '/control/strategy', title: '自动联动策略配置', icon: 'SetUp', permission: 'menu-control-strategy' },
      { path: '/control/group', title: '分组控制', icon: 'Grid', permission: 'menu-control-group' },
      { path: '/control/fertilizer', title: '水肥配方控制', icon: 'Pouring', permission: 'menu-control-fertilizer' },
      { path: '/control/logs', title: '控制日志与水电', icon: 'Document', permission: 'menu-control-logs' },
    ],
  },
  {
    title: '告警消息中心',
    icon: 'BellFilled',
    permission: 'menu-alarm',
    children: [
      { path: '/alarm/realtime', title: '告警实时中心', icon: 'Bell', permission: 'menu-alarm-realtime' },
      { path: '/alarm/process', title: '告警处理流程', icon: 'Connection', permission: 'menu-alarm-process' },
      { path: '/alarm/rules', title: '告警规则配置', icon: 'SetUp', permission: 'menu-alarm-rules' },
      { path: '/alarm/history', title: '告警历史查询', icon: 'Document', permission: 'menu-alarm-history' },
      { path: '/alarm/statistics', title: '告警统计分析', icon: 'DataAnalysis', permission: 'menu-alarm-statistics' },
    ],
  },
  {
    title: '生产农事管理',
    icon: 'Crop',
    permission: 'menu-farm',
    children: [
      { path: '/farm/plot', title: '地块档案管理', icon: 'Crop', permission: 'menu-farm-plot' },
      { path: '/farm/gis', title: '地块GIS地图', icon: 'MapLocation', permission: 'menu-farm-gis' },
      { path: '/farm/plan', title: '种植计划管理', icon: 'Tickets', permission: 'menu-farm-plan' },
      { path: '/farm/order', title: '农事工单派单', icon: 'Promotion', permission: 'menu-farm-order' },
      { path: '/farm/record', title: '农事执行打卡与台账', icon: 'EditPen', permission: 'menu-farm-record' },
      { path: '/farm/stock', title: '农资库存管理', icon: 'Box', permission: 'menu-farm-stock' },
      { path: '/farm/harvest', title: '采收与产量管理', icon: 'DataAnalysis', permission: 'menu-farm-harvest' },
    ],
  },
  {
    title: '产销对接与订单管理',
    icon: 'ShoppingCart',
    permission: 'menu-sales',
    children: [
      { path: '/sales/products', title: '农产品上架管理', icon: 'Goods', permission: 'menu-sales-products' },
      { path: '/sales/orders', title: '订单管理', icon: 'Tickets', permission: 'menu-sales-orders' },
      { path: '/sales/shipments', title: '发货与物流管理', icon: 'Van', permission: 'menu-sales-shipments' },
      { path: '/sales/statistics', title: '销售统计', icon: 'TrendCharts', permission: 'menu-sales-statistics' },
      { path: '/sales/customers', title: '客户档案管理', icon: 'UserFilled', permission: 'menu-sales-customers' },
    ],
  },
  {
    title: '农业专家与病虫害知识库',
    icon: 'Reading',
    permission: 'menu-knowledge',
    children: [
      { path: '/knowledge/overview', title: '农业专家知识库总览', icon: 'Reading', permission: 'menu-know-overview' },
      { path: '/knowledge/pests', title: '病虫害知识库', icon: 'Crop', permission: 'menu-know-pests' },
      { path: '/knowledge/pest-plans', title: '病虫害防治方案库', icon: 'FirstAidKit', permission: 'menu-know-pest-plans' },
      { path: '/knowledge/manage', title: '知识库内容管理', icon: 'Management', permission: 'menu-know-manage' },
    ],
  },
]

const activeMenu = computed(() => route.path)
const pageTitle = computed(() => route.meta.title || '')

// 按当前角色权限点过滤菜单：父级分组 + 子菜单都必须有 permission 并通过校验
const menuList = computed(() =>
  menus
    .filter((menu) => auth.hasPermission(menu.permission))
    .map((menu) =>
      menu.children
        ? { ...menu, children: menu.children.filter((c) => auth.hasPermission(c.permission)) }
        : menu
    )
    .filter((menu) => (menu.children ? menu.children.length > 0 : true))
)

const roleNameMap = {
  admin: '系统管理员',
  manager: '农场管理者',
  operator: '运维人员',
  sales: '产销业务员',
  agronomist: '农技人员',
}
const roleName = computed(() => (auth.userInfo ? roleNameMap[auth.userInfo.roleCode] || auth.userInfo.roleCode : ''))

function handleCommand(command) {
  if (command === 'profile') {
    router.push('/profile')
  } else if (command === 'password') {
    router.push('/profile/password')
  } else if (command === 'logout') {
    handleLogout()
  }
}

async function handleLogout() {
  await ElMessageBox.confirm('确定要退出登录吗？', '提示', {
    confirmButtonText: '退出',
    cancelButtonText: '取消',
    type: 'warning',
  })
  auth.logout()
  ElMessage.success('已退出登录')
  router.replace('/login')
}

// 站内消息定时刷新 + 跨标签页同步：管理员在其他标签页指派工单后，被指派人无需刷新即可收到工单信息
let msgTimer = null

function handleBizStoreChange(e) {
  if (e.key === 'samp_biz_store_v1') loadMessages()
}

function handleDatabaseUpdate() {
  databaseUpdateKey.value += 1
  ElMessage.info('检测到数据库数据变更，当前页面已刷新')
}

function handleDatabaseSyncError() {
  ElMessage.error('数据库同步失败，请检查后端服务和 MySQL 连接')
}

onMounted(() => {
  loadMessages()
  msgTimer = setInterval(loadMessages, 20000)
  window.addEventListener('storage', handleBizStoreChange)
  window.addEventListener('samp:database-updated', handleDatabaseUpdate)
  window.addEventListener('samp:database-sync-error', handleDatabaseSyncError)
})

onBeforeUnmount(() => {
  if (msgTimer) clearInterval(msgTimer)
  window.removeEventListener('storage', handleBizStoreChange)
  window.removeEventListener('samp:database-updated', handleDatabaseUpdate)
  window.removeEventListener('samp:database-sync-error', handleDatabaseSyncError)
})

</script>

<template>
  <div class="layout">
    <aside class="sidebar" :class="{ collapsed }">
      <div class="logo">
        <div class="logo-badge">
          <el-icon :size="20"><Crop /></el-icon>
        </div>
        <div v-show="!collapsed" class="logo-text">
          <span class="logo-title">智慧农业管理平台</span>
          <span class="logo-sub">Smart Agriculture</span>
        </div>
      </div>

      <el-scrollbar class="menu-scroll">
        <el-menu
          :default-active="activeMenu"
          :collapse="collapsed"
          :collapse-transition="false"
          router
          unique-opened
          background-color="transparent"
          text-color="var(--samp-sidebar-text)"
          active-text-color="var(--samp-sidebar-active-text)"
        >
          <template v-for="menu in menuList" :key="menu.title">
            <el-sub-menu v-if="menu.children" :index="menu.title">
              <template #title>
                <el-icon><component :is="menu.icon" /></el-icon>
                <span>{{ menu.title }}</span>
              </template>
              <el-menu-item v-for="child in menu.children" :key="child.path" :index="child.path">
                <el-icon><component :is="child.icon" /></el-icon>
                <span>{{ child.title }}</span>
              </el-menu-item>
            </el-sub-menu>
            <el-menu-item v-else :index="menu.path">
              <el-icon><component :is="menu.icon" /></el-icon>
              <span>{{ menu.title }}</span>
            </el-menu-item>
          </template>
        </el-menu>
      </el-scrollbar>

      <div v-show="!collapsed" class="sidebar-foot">
        <div class="foot-tip">
          <el-icon><Sunny /></el-icon>
          <span>智慧农业 · 绿色生产</span>
        </div>
      </div>
    </aside>

    <div class="main">
      <header class="topbar">
        <div class="topbar-left">
          <el-icon class="collapse-btn" :size="18" @click="collapsed = !collapsed">
            <Expand v-if="collapsed" />
            <Fold v-else />
          </el-icon>
          <div class="page-heading">
            <el-breadcrumb separator="/">
              <el-breadcrumb-item>首页</el-breadcrumb-item>
              <el-breadcrumb-item>{{ pageTitle }}</el-breadcrumb-item>
            </el-breadcrumb>
            <span class="page-title-top">{{ pageTitle }}</span>
          </div>
        </div>

        <div class="topbar-right">
          <el-popover v-model:visible="msgVisible" placement="bottom-end" :width="360" trigger="click">
            <template #reference>
              <el-badge :value="unreadCount" :hidden="unreadCount === 0" class="bell">
                <el-icon :size="18"><Bell /></el-icon>
              </el-badge>
            </template>
            <div class="msg-panel">
              <div class="msg-panel-head">
                <span class="msg-panel-title">消息通知</span>
                <el-button v-if="unreadCount" link type="primary" size="small" @click="markAllRead">全部已读</el-button>
              </div>
              <el-scrollbar v-if="messages.length" max-height="320">
                <div v-for="m in messages" :key="m.id" class="msg-item" :class="{ unread: !m.read }" @click="openMessage(m)">
                  <div class="msg-item-top">
                    <span class="msg-type">{{ m.type }}</span>
                    <span v-if="!m.read" class="msg-dot"></span>
                  </div>
                  <div class="msg-item-title">{{ m.title }}</div>
                  <div class="msg-item-content">{{ m.content }}</div>
                  <div class="msg-item-time">{{ m.createTime }}</div>
                </div>
              </el-scrollbar>
              <el-empty v-else description="暂无消息" :image-size="60" />
            </div>
          </el-popover>

          <el-dropdown trigger="click" @command="handleCommand">
            <div class="user-trigger">
              <el-avatar :size="34" class="avatar">
                <img v-if="auth.userInfo?.avatar" :src="auth.userInfo.avatar" alt="用户头像" />
                <span v-else>{{ auth.userInfo?.name?.charAt(0) }}</span>
              </el-avatar>
              <div class="user-meta">
                <span class="user-name">{{ auth.userInfo?.name }}</span>
                <span class="user-role">{{ roleName }}</span>
              </div>
              <el-icon class="arrow"><ArrowDown /></el-icon>
            </div>
            <template #dropdown>
              <el-dropdown-menu>
                <el-dropdown-item command="profile"><el-icon><User /></el-icon>基本资料</el-dropdown-item>
                <el-dropdown-item command="password"><el-icon><Key /></el-icon>修改密码</el-dropdown-item>
                <el-dropdown-item command="logout" divided><el-icon><SwitchButton /></el-icon>退出登录</el-dropdown-item>
              </el-dropdown-menu>
            </template>
          </el-dropdown>
        </div>
      </header>

      <main class="content">
        <router-view :key="databaseUpdateKey" />
      </main>
    </div>
  </div>
</template>

<style scoped>
.layout {
  display: flex;
  height: 100vh;
  overflow: hidden;
  background: var(--samp-bg);
}

/* ---------------- 侧边栏 ---------------- */
.sidebar {
  width: 232px;
  background: var(--samp-sidebar-bg);
  border-right: 1px solid var(--samp-border);
  transition: width 0.2s;
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.sidebar.collapsed {
  width: 64px;
}

.logo {
  height: 64px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 0 16px;
  border-bottom: 1px solid var(--samp-border);
  white-space: nowrap;
  overflow: hidden;
}

.logo-badge {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #fff;
  background: linear-gradient(135deg, #16a34a, #0f7b38);
  box-shadow: 0 6px 14px rgba(22, 163, 74, 0.28);
  flex-shrink: 0;
}

.logo-text {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.logo-title {
  font-size: 15px;
  font-weight: 700;
  color: var(--samp-text-main);
}

.logo-sub {
  font-size: 10px;
  color: var(--samp-text-secondary);
  letter-spacing: 0.4px;
}

.menu-scroll {
  flex: 1;
  overflow-y: auto;
  padding: 10px 8px;
}

.sidebar :deep(.el-menu) {
  border-right: none;
}

.sidebar :deep(.el-menu-item),
.sidebar :deep(.el-sub-menu__title) {
  height: 44px;
  line-height: 44px;
  margin: 4px 0;
  border-radius: 10px;
}

.sidebar :deep(.el-menu-item:hover),
.sidebar :deep(.el-sub-menu__title:hover) {
  background-color: #f3f5f8;
}

.sidebar :deep(.el-menu-item.is-active) {
  background: var(--samp-sidebar-active-bg) !important;
  font-weight: 600;
}

.sidebar-foot {
  padding: 12px 16px;
  border-top: 1px solid var(--samp-border);
}

.foot-tip {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border-radius: 10px;
  font-size: 12px;
  color: var(--samp-text-secondary);
  background: #f7f9fb;
}

.foot-tip .el-icon {
  color: var(--el-color-primary);
}

/* ---------------- 主区域 ---------------- */
.main {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.topbar {
  height: 64px;
  background: #fff;
  border-bottom: 1px solid var(--samp-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 20px;
  flex-shrink: 0;
}

.topbar-left {
  display: flex;
  align-items: center;
  gap: 14px;
}

.collapse-btn {
  cursor: pointer;
  color: #5c6470;
  padding: 6px;
  border-radius: 8px;
}

.collapse-btn:hover {
  background: #f3f5f8;
}

.page-heading {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.page-heading :deep(.el-breadcrumb) {
  font-size: 12px;
  line-height: 1;
  margin-bottom: 2px;
}

.page-heading :deep(.el-breadcrumb__inner) {
  color: #9aa1ad;
  font-weight: 400;
}

.page-title-top {
  font-size: 16px;
  font-weight: 700;
  color: var(--samp-text-main);
}

.topbar-right {
  display: flex;
  align-items: center;
  gap: 18px;
}

.bell {
  cursor: pointer;
  color: #5c6470;
}

.msg-panel {
  display: flex;
  flex-direction: column;
}

.msg-panel-head {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding-bottom: 10px;
  border-bottom: 1px solid var(--samp-border);
  margin-bottom: 6px;
}

.msg-panel-title {
  font-weight: 600;
  font-size: 14px;
  color: var(--samp-text-main);
}

.msg-item {
  padding: 10px 4px;
  border-bottom: 1px solid #f1f3f5;
  cursor: pointer;
  border-radius: 4px;
}

.msg-item.unread {
  background: #f0fdf4;
}

.msg-item:hover {
  background: #f6f8fa;
}

.msg-item-top {
  display: flex;
  align-items: center;
  gap: 6px;
}

.msg-type {
  font-size: 11px;
  color: #16a34a;
  background: #e8f7ee;
  padding: 1px 6px;
  border-radius: 4px;
}

.msg-dot {
  width: 6px;
  height: 6px;
  border-radius: 50%;
  background: #f56c6c;
}

.msg-item-title {
  font-size: 13px;
  font-weight: 600;
  color: var(--samp-text-main);
  margin: 6px 0 2px;
}

.msg-item-content {
  font-size: 12px;
  color: #5c6470;
  line-height: 1.5;
}

.msg-item-time {
  font-size: 11px;
  color: #adb5bd;
  margin-top: 4px;
}

.user-trigger {
  display: flex;
  align-items: center;
  gap: 10px;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 10px;
}

.user-trigger:hover {
  background: #f7f9fb;
}

.avatar {
  background: linear-gradient(135deg, #34d399, #16a34a);
  color: #fff;
  font-weight: 600;
  flex-shrink: 0;
  overflow: hidden;
}

.avatar img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.user-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.2;
}

.user-name {
  font-size: 14px;
  font-weight: 600;
  color: var(--samp-text-main);
}

.user-role {
  font-size: 11px;
  color: var(--samp-text-secondary);
}

.arrow {
  color: #9aa1ad;
  font-size: 12px;
}

.content {
  flex: 1;
  overflow-y: auto;
  padding: 20px;
}
</style>