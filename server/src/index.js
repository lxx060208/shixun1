import app from './app.js'
import { PORT } from './config.js'

app.listen(PORT, () => {
  console.log(`智慧农业综合管理平台后端已启动：http://localhost:${PORT}`)
  console.log(`健康检查：http://localhost:${PORT}/api/health`)
})
