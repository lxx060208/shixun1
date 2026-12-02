// MySQL 连接池（mysql2/promise）
import mysql from 'mysql2/promise'
import dotenv from 'dotenv'
import { fileURLToPath } from 'url'
import path from 'path'

dotenv.config({ path: path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '.env') })

export const pool = mysql.createPool({
  host: process.env.DB_HOST || '127.0.0.1',
  port: Number(process.env.DB_PORT || 3306),
  user: process.env.DB_USER || 'root',
  password: process.env.DB_PASSWORD || '123456',
  database: process.env.DB_NAME || 'samp',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0,
  charset: 'utf8mb4',
  dateStrings: true, // DATETIME/DATE 以字符串返回，方便前端直接展示
  namedPlaceholders: true,
})

/** 查询多行 */
export async function query(sql, params) {
  const [rows] = await pool.query(sql, params)
  return rows
}

/** 查询单行 */
export async function queryOne(sql, params) {
  const rows = await query(sql, params)
  return rows[0] || null
}

/** 执行写入，返回 ResultSetHeader */
export async function execute(sql, params) {
  const [result] = await pool.query(sql, params)
  return result
}

/** 启动健康检查 */
export async function checkConnection() {
  const conn = await pool.getConnection()
  try {
    await conn.ping()
    return true
  } finally {
    conn.release()
  }
}
