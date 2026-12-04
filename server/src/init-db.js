// 一键初始化数据库：创建 samp 库 → 执行 schema.sql 建表 → 导入 seed.sql 种子数据
// 运行方式（server 目录下）：npm run init-db
import 'dotenv/config'
import mysql from 'mysql2/promise'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

async function main() {
  const host = process.env.DB_HOST || '127.0.0.1'
  const port = Number(process.env.DB_PORT || 3306)
  const user = process.env.DB_USER || 'root'
  const password = process.env.DB_PASSWORD || ''
  const dbName = process.env.DB_NAME || 'samp'

  const conn = await mysql.createConnection({ host, port, user, password, multipleStatements: true })
  console.log(`连接 MySQL（${host}:${port}）成功`)

  await conn.query(`CREATE DATABASE IF NOT EXISTS \`${dbName}\` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`)
  await conn.query(`USE \`${dbName}\``)
  console.log(`已创建/选择数据库 \`${dbName}\``)

  const schema = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'schema.sql'), 'utf8')
  const seed = fs.readFileSync(path.join(__dirname, '..', '..', 'database', 'seed.sql'), 'utf8')

  await conn.query(schema)
  console.log('已执行 schema.sql（41 张表）')

  const [[{ count }]] = await conn.query('SELECT COUNT(*) AS count FROM users')
  if (Number(count) === 0) {
    await conn.query(seed)
    console.log('已执行 seed.sql（种子数据）')
  } else {
    console.log('检测到已有数据，跳过 seed.sql（保留现有数据）')
  }

  await conn.end()
  console.log('数据库初始化完成 ✔')
}

main().catch((e) => {
  console.error('初始化失败：', e.message)
  process.exit(1)
})
