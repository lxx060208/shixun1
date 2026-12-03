import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import vueDevTools from 'vite-plugin-vue-devtools'

// https://vite.dev/config/
export default defineConfig({
  plugins: [
    vue(),
    vueDevTools(),
  ],
  // 队友 src/api/index.js 里用了 __USE_REMOTE 和 __remote 但没定义，
  // 补成 false/null 让代码安全跳过 remote 分支，走队友原生 Mock+sync 架构
  define: {
    __USE_REMOTE: 'false',
    __remote: 'null',
  },
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      // 前端开发环境下，把 /api 请求代理到 Node.js 后端（队友后端端口 3001）
      '/api': {
        target: 'http://localhost:3001',
        changeOrigin: true,
      },
    },
  },
})
