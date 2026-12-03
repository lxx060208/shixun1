# SAMP 后端（Node.js + MySQL）

智慧农业综合管理平台后端，连接 MySQL/MariaDB 中的 `samp` 库（41 张表）。

## 启动

```bash
cd server
npm install
npm start          # 或 npm run dev 开启热重载
```

默认监听 `http://localhost:3001`，连接参数在 `server/.env`：

```
DB_HOST=127.0.0.1
DB_PORT=3306
DB_USER=root
DB_PASSWORD=123456
DB_NAME=samp
JWT_SECRET=...
```

## 前端接入

前端根目录 `.env`：

```
VITE_USE_REMOTE=1
VITE_API_BASE_URL=http://localhost:3001/api
```

- `VITE_USE_REMOTE=1` → 所有 `@/api` 函数调用 `src/api/remote.js`，走真实后端；
- 注释掉或设为 `0` → 回退到原 localStorage mock（组件代码零改动）。

启动前端：`npm run dev`（默认 http://localhost:5173）。

## 接口设计

| 前缀 | 说明 |
|---|---|
| `POST /api/auth/login` | 登录（bcrypt 校验、失败锁定、JWT 令牌） |
| `GET /api/auth/me` | 会话校验 + 权限点 |
| `POST /api/auth/change-password` | 改密（旧令牌失效） |
| `GET/PUT/POST/PATCH/DELETE /api/t/:表` | 41 张表的通用 CRUD（白名单 + 参数化查询） |
| `GET /api/stats/dashboard` 等 | 仪表盘/大屏聚合统计 |
| `GET /api/meta/tables` | 表结构自描述 |

统一响应：`{ code, message, data }`，`code=200` 成功。

## 验证脚本

```bash
node verify.mjs   # 健康检查 + 登录 + 会话
node smoke.mjs    # 10 张表读取 + 增删改
node e2e.mjs      # 端到端取数（模拟前端调用链）
```

## 安全说明

- 表名/字段白名单 + 参数化查询，避免 SQL 注入；
- 密码用 bcrypt 存储，所有对外接口剔除 `password/failedAttempts/lockedUntil`；
- JWT 携带签发时间，改密后旧令牌自动失效；
- 登录失败 5 次锁定 10 分钟，3 次后需验证码（验证码由前端处理）。
