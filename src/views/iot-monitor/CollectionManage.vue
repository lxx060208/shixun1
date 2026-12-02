<script setup>
import { ref, reactive, computed, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { getDevicesApi, saveDeviceApi, deleteDeviceApi, toggleDeviceApi, getHistoryApi } from '@/api/iot'
import { useAuthStore } from '@/stores/auth'

const route = useRoute()
const auth = useAuthStore()
const canManageDevices = computed(() => ['admin', 'manager'].includes(auth.userInfo?.roleCode))

const loading = ref(true)
const devices = ref([])
const onlyOffline = ref(false)

// 设备表单
const dialogVisible = ref(false)
const saving = ref(false)
const formRef = ref()
const form = reactive({ id: null, name: '', type: 'air', location: '', frequency: 60 })

const typeOptions = [
  { value: 'air', label: '空气' },
  { value: 'soil', label: '土壤' },
  { value: 'water', label: '水质' },
  { value: 'weather', label: '气象' },
  { value: 'camera', label: '视频' },
]

const rules = {
  name: [{ required: true, message: '请输入传感器名称', trigger: 'blur' }],
  location: [{ required: true, message: '请输入安装位置', trigger: 'blur' }],
  type: [{ required: true, message: '请选择类型', trigger: 'change' }],
}

// 历史查询
const historyType = ref('all')
const historyKeyword = ref('')
const historyRows = ref([])
const historyTotal = ref(0)
const historyPage = ref(1)
const pageSize = 10

const disabledMap = { online: 'offline', offline: 'online' }

const filteredDevices = computed(() =>
  onlyOffline.value ? devices.value.filter((d) => d.status !== 'online') : devices.value
)

function statusLabel(status) {
  return { online: '在线', offline: '掉线', fault: '故障', maintenance: '维修中' }[status] || '未知'
}

function statusType(status) {
  return { online: 'success', offline: 'info', fault: 'danger', maintenance: 'warning' }[status] || 'info'
}

async function loadDevices() {
  devices.value = await getDevicesApi()
}

async function queryHistory() {
  const res = await getHistoryApi({
    type: historyType.value,
    keyword: historyKeyword.value,
    page: historyPage.value,
    pageSize,
  })
  historyRows.value = res.rows
  historyTotal.value = res.total
  const maxPage = Math.max(1, Math.ceil(res.total / pageSize))
  if (historyPage.value > maxPage) {
    historyPage.value = maxPage
    return queryHistory()
  }
}

async function loadAll() {
  loading.value = true
  await loadDevices()
  await queryHistory()
  loading.value = false
}

function resetForm() {
  Object.assign(form, { id: null, name: '', type: 'air', location: '', frequency: 60 })
}

function openAdd() {
  resetForm()
  dialogVisible.value = true
}

function openEdit(row) {
  Object.assign(form, row)
  dialogVisible.value = true
}

async function handleSave() {
  await formRef.value.validate()
  saving.value = true
  await saveDeviceApi({ ...form })
  saving.value = false
  dialogVisible.value = false
  ElMessage.success('保存成功')
  await loadDevices()
}

async function handleDelete(row) {
  await ElMessageBox.confirm(`确定删除传感器「${row.name}」吗？`, '提示', { type: 'warning' })
  await deleteDeviceApi(row.id)
  ElMessage.success('已删除')
  await loadDevices()
}

async function handleToggle(row) {
  await toggleDeviceApi(row.id)
  ElMessage.success(row.status === 'online' ? '已标记为掉线' : '已恢复在线')
  await loadDevices()
}

function searchHistory() {
  historyPage.value = 1
  queryHistory()
}

onMounted(() => {
  const t = route.query.type
  if (['air', 'soil', 'water', 'weather'].includes(t)) {
    historyType.value = t
  }
  loadAll()
})
</script>

<template>
  <div v-loading="loading" class="page-container">
    <div class="page-header">
      <div>
        <h3 class="page-title">采集管理与历史查询</h3>
        <p class="page-subtitle">传感器注册 · 采集频率配置 · 掉线检测 · 分页历史数据</p>
      </div>
      <el-button v-if="canManageDevices" type="primary" :icon="'Plus'" @click="openAdd">新增传感器</el-button>
    </div>

    <!-- 设备管理 -->
    <el-card shadow="never" class="block">
      <template #header>
        <div class="card-head">
          <span class="panel-title">传感器设备</span>
          <el-switch v-model="onlyOffline" active-text="仅看异常" style="--el-switch-on-color: #e11d48" />
        </div>
      </template>
      <el-table :data="filteredDevices" size="small" stripe>
        <el-table-column prop="name" label="名称" min-width="140" />
        <el-table-column label="类型" width="90">
          <template #default="{ row }">
            <el-tag size="small" effect="light">{{ row.typeName }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="location" label="安装位置" min-width="120" />
        <el-table-column label="采集频率" width="110">
          <template #default="{ row }">
            <span v-if="row.frequency">{{ row.frequency }} 秒</span>
            <el-tag v-else size="small" type="info">实时</el-tag>
          </template>
        </el-table-column>
        <el-table-column prop="lastOnline" label="最后在线" min-width="150" />
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <span class="status-cell">
              <i class="status-dot" :class="row.status === 'online' ? 'is-on' : 'is-off'" />
              <el-tag :type="statusType(row.status)" size="small" effect="light">
                {{ statusLabel(row.status) }}
              </el-tag>
            </span>
          </template>
        </el-table-column>
        <el-table-column label="操作" width="200" fixed="right">
          <template #default="{ row }">
            <template v-if="canManageDevices">
              <el-button link type="primary" size="small" @click="openEdit(row)">编辑</el-button>
              <el-button
                v-if="['online', 'offline'].includes(row.status)"
                link
                :type="row.status === 'online' ? 'warning' : 'success'"
                size="small"
                @click="handleToggle(row)"
              >
                {{ disabledMap[row.status] === 'offline' ? '标记掉线' : '恢复在线' }}
              </el-button>
              <el-button link type="danger" size="small" @click="handleDelete(row)">删除</el-button>
            </template>
            <span v-else class="text-muted">只读</span>
          </template>
        </el-table-column>
      </el-table>
    </el-card>

    <!-- 历史查询 -->
    <el-card shadow="never" class="block">
      <template #header><span class="panel-title">历史数据查询</span></template>
      <div class="toolbar">
        <el-select v-model="historyType" placeholder="数据类型" style="width: 140px" @change="searchHistory">
          <el-option label="全部类型" value="all" />
          <el-option label="空气" value="air" />
          <el-option label="土壤" value="soil" />
          <el-option label="水质" value="water" />
          <el-option label="气象" value="weather" />
        </el-select>
        <el-input
          v-model="historyKeyword"
          placeholder="搜索设备/参数/类型"
          clearable
          style="width: 220px"
          :prefix-icon="'Search'"
          @keyup.enter="searchHistory"
          @clear="searchHistory"
        />
        <el-button type="primary" :icon="'Search'" @click="searchHistory">查询</el-button>
      </div>
      <el-table :data="historyRows" size="small" stripe>
        <el-table-column prop="time" label="采集时间" min-width="150" />
        <el-table-column prop="deviceId" label="设备编号" width="110" />
        <el-table-column prop="deviceName" label="设备名称" min-width="130" />
        <el-table-column prop="type" label="类型" width="80" />
        <el-table-column prop="param" label="参数" width="100" />
        <el-table-column label="数值" width="100">
          <template #default="{ row }">{{ row.value }} {{ row.unit }}</template>
        </el-table-column>
        <el-table-column label="状态" width="90">
          <template #default="{ row }">
            <span class="status-cell">
              <i class="status-dot" :class="row.status === 'normal' ? 'is-on' : 'is-warn'" />
              <el-tag :type="row.status === 'normal' ? 'success' : 'warning'" size="small" effect="light">
                {{ row.status === 'normal' ? '正常' : '偏高' }}
              </el-tag>
            </span>
          </template>
        </el-table-column>
      </el-table>
      <div class="pager">
        <el-pagination
          v-model:current-page="historyPage"
          :page-size="pageSize"
          :total="historyTotal"
          background
          layout="total, prev, pager, next"
          @current-change="queryHistory"
        />
      </div>
    </el-card>

    <!-- 新增/编辑对话框 -->
    <el-dialog v-model="dialogVisible" :title="form.id ? '编辑传感器' : '新增传感器'" width="460px">
      <el-form ref="formRef" :model="form" :rules="rules" label-width="80px">
        <el-form-item label="名称" prop="name">
          <el-input v-model="form.name" placeholder="如：空气站-A2" />
        </el-form-item>
        <el-form-item label="类型" prop="type">
          <el-select v-model="form.type" style="width: 100%">
            <el-option v-for="t in typeOptions" :key="t.value" :label="t.label" :value="t.value" />
          </el-select>
        </el-form-item>
        <el-form-item label="位置" prop="location">
          <el-input v-model="form.location" placeholder="如：2号温室" />
        </el-form-item>
        <el-form-item label="采集频率">
          <el-input-number v-model="form.frequency" :min="10" :max="3600" :step="10" />
          <span class="freq-tip">秒/次</span>
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialogVisible = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="handleSave">保存</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.page-header { display: flex; align-items: center; justify-content: space-between; }

.block { margin-bottom: 16px; animation: riseIn 0.5s cubic-bezier(0.22, 0.9, 0.3, 1) backwards; }
.block + .block { animation-delay: 90ms; }

.card-head { display: flex; align-items: center; justify-content: space-between; }

.toolbar { display: flex; align-items: center; gap: 12px; margin-bottom: 14px; flex-wrap: wrap; }

.pager { display: flex; justify-content: flex-end; margin-top: 14px; }

.freq-tip { margin-left: 10px; font-size: 12px; color: var(--samp-text-secondary); }

/* 状态圆点：在线呼吸、掉线/偏高闪烁 */
.status-cell { display: inline-flex; align-items: center; gap: 6px; }
.status-dot {
  width: 8px;
  height: 8px;
  border-radius: 50%;
  flex-shrink: 0;
  background: #94a3b8;
}
.status-dot.is-on {
  background: #16a34a;
  animation: dotPulse 1.8s ease-in-out infinite;
}
.status-dot.is-off { background: #e11d48; animation: dotBlink 1.2s ease-in-out infinite; }
.status-dot.is-warn { background: #f59e0b; animation: dotBlink 1.2s ease-in-out infinite; }

@keyframes dotPulse {
  0% { box-shadow: 0 0 0 0 rgba(22, 163, 74, 0.45); }
  70% { box-shadow: 0 0 0 6px rgba(22, 163, 74, 0); }
  100% { box-shadow: 0 0 0 0 rgba(22, 163, 74, 0); }
}

@keyframes dotBlink {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.3; }
}

@keyframes riseIn {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}

@media (prefers-reduced-motion: reduce) {
  .block,
  .status-dot {
    animation: none !important;
    transition: none !important;
  }
}
</style>