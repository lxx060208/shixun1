import { createApp } from 'vue'
import { createPinia } from 'pinia'
import ElementPlus from 'element-plus'
import 'element-plus/dist/index.css'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import * as ElementPlusIconsVue from '@element-plus/icons-vue'

import App from './App.vue'
import router from './router'
import './styles/index.css'
import { backendUp, pullSnapshot, markHydrated, resetHydrated, isSyncWriteInProgress } from './api/sync'
import { hydrateDb } from './api/db'
import { hydrateDevices } from './api/iot'
import { hydrateBiz } from './api/index'

const app = createApp(App)

window.addEventListener('samp:unauthorized', () => {
  const redirect = window.location.pathname + window.location.search
  router.replace({
    path: '/login',
    query: redirect && redirect !== '/login' ? { redirect } : undefined,
  }).catch(() => {})
})

app.use(createPinia())
app.use(router)
app.use(ElementPlus, { locale: zhCn })

// 全局注册 Element Plus 图标组件
for (const [key, component] of Object.entries(ElementPlusIconsVue)) {
  app.component(key, component)
}

function hydrateFromBackend(snapshot) {
  hydrateDb(snapshot)
  hydrateDevices(snapshot.iotDevices)
  hydrateBiz(snapshot)
}

function snapshotFingerprint(snapshot) {
  return Object.keys(snapshot).sort().map((table) => {
    const rows = snapshot[table]
    const value = Array.isArray(rows)
      ? rows.map((row) => JSON.stringify(row)).sort().join(',')
      : JSON.stringify(rows)
    return `${table}:${value}`
  }).join('|')
}

let lastSnapshotFingerprint = ''
let syncWarningShown = false
let pollInFlight = false
let pollAgain = false

async function pollDatabase() {
  if (!localStorage.getItem('samp_token') || document.visibilityState === 'hidden') return
  if (pollInFlight) {
    pollAgain = true
    return
  }
  const tokenAtStart = localStorage.getItem('samp_token')
  pollInFlight = true
  try {
    const snapshot = await pullSnapshot()
    if (localStorage.getItem('samp_token') !== tokenAtStart) return
    if (isSyncWriteInProgress()) return
    const fingerprint = snapshotFingerprint(snapshot)
    if (fingerprint !== lastSnapshotFingerprint) {
      hydrateFromBackend(snapshot)
      lastSnapshotFingerprint = fingerprint
      window.dispatchEvent(new Event('samp:database-updated'))
    }
    markHydrated()
    syncWarningShown = false
  } catch (e) {
    if (!syncWarningShown) {
      console.warn('[sync] MySQL 数据同步失败，稍后重试', e)
      syncWarningShown = true
    }
  } finally {
    pollInFlight = false
    if (pollAgain) {
      pollAgain = false
      pollDatabase()
    }
  }
}

// 启动时以 MySQL 为准，之后每 10 秒检测一次数据库直接变更。
async function bootstrap() {
  if (await backendUp() && localStorage.getItem('samp_token')) await pollDatabase()
}

window.addEventListener('samp:authenticated', () => {
  lastSnapshotFingerprint = ''
  resetHydrated()
  pollDatabase()
})

bootstrap().finally(() => {
  window.setInterval(pollDatabase, 10000)
  app.mount('#app')
})