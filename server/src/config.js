import 'dotenv/config'
import mysql from 'mysql2/promise'

// MySQL 连接池
const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || 'samp',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  dateStrings: true,
})

export const JWT_SECRET = process.env.JWT_SECRET || 'samp_dev_secret_change_me'
export const JWT_EXPIRES_IN = process.env.JWT_EXPIRES_IN || process.env.JWT_EXPIRES || '7d'
export const PORT = Number(process.env.PORT || 3000)

export default pool
