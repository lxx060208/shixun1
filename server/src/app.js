import express from 'express'
import cors from 'cors'
import authRouter from './routes/auth.js'
import dataRouter from './routes/data.js'
import pool from './config.js'

const app = express()

app.use(cors())
app.use(express.json({ limit: '25mb' }))

// 健康检查
app.get('/api/health', async (req, res, next) => {
  try {
    await pool.query('SELECT 1')
    return res.json({ code: 200, message: 'ok', data: { status: 'up', time: new Date().toISOString() } })
  } catch (e) {
    return next(e)
  }
})

app.use('/api/auth', authRouter)
app.use('/api/data', dataRouter)

// 404
app.use((req, res) => {
  res.status(404).json({ code: 404, message: '接口不存在', data: null })
})

// 统一错误处理
app.use((err, req, res, next) => {
  console.error('[error]', err.message)
  res.status(err.statusCode || 500).json({ code: err.statusCode || 500, message: err.message || '服务器内部错误', data: null })
})

export default app
