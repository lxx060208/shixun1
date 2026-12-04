// Axios 实例与统一请求封装，用于访问 Node.js 后端 REST API。
import axios from 'axios'

const request = axios.create({
  baseURL: import.meta.env?.VITE_API_BASE_URL || '/api',
  timeout: 10000,
})

// 请求拦截：注入 Token 鉴权头
request.interceptors.request.use(
  (config) => {
    // 登录态永久保存在 localStorage（关闭浏览器后仍保持登录）
    const token = localStorage.getItem('samp_token')
    if (token) {
      config.headers.Authorization = `Bearer ${token}`
    }
    return config
  },
  (error) => Promise.reject(error),
)

// 响应拦截：统一解包与错误处理
request.interceptors.response.use(
  (response) => {
    const data = response.data
    // 约定后端统一返回 { code, message, data }
    if (data && typeof data === 'object' && 'code' in data) {
      if (data.code === 200 || data.code === 0) return data.data
      return Promise.reject(new Error(data.message || '请求失败'))
    }
    return data
  },
  (error) => {
    // 后端返回 { code, message, data } 时，把业务信息挂到 Error 上，便于前端读取 err.message / err.code / err.failedAttempts
    const data = error.response?.data
    if (data && typeof data === 'object') {
      if (error.response?.status === 401) {
        window.dispatchEvent(new CustomEvent('samp:unauthorized'))
      }
      const err = new Error(data.message || error.message || '请求失败')
      err.code = data.bizCode ?? data.code ?? error.response?.status
      err.failedAttempts = data.failedAttempts
      err.status = error.response?.status
      return Promise.reject(err)
    }
    return Promise.reject(error)
  },
)

export default request