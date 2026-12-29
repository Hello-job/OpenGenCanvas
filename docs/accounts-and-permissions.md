# 账户与权限

已实现邮箱密码登录、PostgreSQL 会话、管理员初始化和恢复、用户管理、后台页面与 API 双重鉴权。公开注册保持关闭，没有默认账户或默认密码。

本地开发登录页在 Vite 开发模式下预填 `admin@localhost` / `123456123456`，点击登录即可。当前开发库的已有管理员已通过 CLI 恢复为该密码；预填本身不创建账户或重置密码，新数据库仍按下述流程初始化。生产构建不包含这些预填值，权限、密码长度和会话校验保持原有规则。

## 初始化与恢复

先配置 `.env` 并运行 `make migrate`，再执行：

```sh
make admin-init ADMIN_EMAIL=you@example.com
```

终端会隐藏输入并要求确认密码。密码为 12–128 个字符，允许空格和 Unicode，不设置强制符号组合。邮箱去除首尾空格并转为小写；按大小写不敏感的账户标识处理。

数据库中已存在任意管理员时，初始化拒绝执行。并发初始化通过 PostgreSQL 事务锁保证只创建一位管理员。不会把第一位网页访客或注册者升级为管理员。

遗忘管理员密码时，在部署机器执行：

```sh
make admin-recover ADMIN_EMAIL=you@example.com
```

仅能恢复已有管理员，不能把普通用户提升为管理员。恢复会启用该管理员并撤销其全部会话和设置密码链接。

Compose 部署对应命令：

```sh
docker compose exec server opengencanvas admin init --email you@example.com
docker compose exec server opengencanvas admin recover --email you@example.com
```

自动化部署可使用 `--password-file /run/secrets/admin_password`，文件必须为普通文件且权限为 `0600` 或 `0400`。容器中需确保运行用户可读。不会从命令行密码参数、公开 HTTP 接口或内置密码初始化。

## 使用流程

- `/login`：邮箱密码登录。未登录访问工作台、画布、账户页或后台时跳转这里。
- `/account`：修改自己的密码或退出登录。修改密码撤销该账户全部会话，随后重新登录。
- `/admin`：仅管理员可见入口。列出用户（每页 50 条）、创建普通用户、修改角色、启用/禁用、重置普通用户密码。
- 创建用户会返回一个一小时有效、只能使用一次的设置密码链接。管理员复制后交给对应用户；系统不自动发送创建账户邮件，也不显示用户现有密码。
- 管理员重置普通用户时撤销其全部会话并替换旧设置密码链接。旧密码在新密码设置完成前仍可登录；如需立即阻断账户，应先禁用。禁用账户不能登录、使用会话或兑换重置链接。
- 管理员账户由本人使用邮件找回，或由部署者使用 CLI 恢复；后台不提供重置其他管理员密码的按钮/API 权限。
- 至少保留一位启用的管理员；最后一位管理员不能被禁用或降为普通用户。所有管理员成员变更与初始化共用事务锁。
- 修改角色或启停须提交用户列表返回的 `version`。Go 锁定用户行后比较版本，仅更新明确提交的权限字段，实际变更后递增版本并撤销会话。过期版本返回 `409 account_version_conflict`，后台刷新列表并保留原草稿，管理员核对后重新编辑。
- 允许同一账户存在多个有效会话，支持共用账户分别操作不同画布。

链接凭据位于 URL fragment，首次打开后从地址栏移除，只在提交时放入请求体。刷新该页面后需要重新打开原链接。数据库只保存令牌哈希；手动转交的链接不证明邮箱归属。

## 可选 SMTP

本轮提供部署环境配置，后台编辑 SMTP 配置的页面尚未实现。留空 `SMTP_HOST` 时不发送邮件，登录页面不显示“忘记密码”入口；管理员创建账户、生成设置密码链接和 CLI 恢复始终可用。

```dotenv
PUBLIC_URL=https://your-domain.example
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_MODE=starttls
SMTP_USERNAME=mailer@example.com
SMTP_PASSWORD=your-mail-service-secret
SMTP_FROM=OpenGenCanvas <mailer@example.com>
```

支持 `starttls`（默认 587，要求升级 TLS）与 `tls`（通常 465，连接即 TLS）。保留证书验证，不允许明文回退。无需认证的受信任中继可同时留空用户名与密码。配置后重启 Go 服务。不要提交 `.env` 或真实凭据。

配置 SMTP 后可以从 `/forgot-password` 申请重置邮件。已存在、缺失、禁用或邮件投递失败的账户均返回统一受理响应；邮件链接一小时有效、一次使用，兑换成功后标记邮箱已验证、更新密码并撤销全部会话。SMTP 配置不会开放注册。

当前邮件发送在有超时限制的 HTTP 请求内完成（10 秒），没有后台重试队列；投递失败时返回统一响应并记录不含收件地址、令牌或 SMTP 密码的日志。接入 River 邮件任务、后台 SMTP 配置与测试、独立验证邮箱流程、公开注册和配额在后续平台设置模块完成。

## 权限边界

| 入口 | 未登录或失效 | 普通用户 | 管理员 |
| --- | --- | --- | --- |
| `/`、`/canvas`、`/account` | 跳转登录 | 自己的身份 | 自己的身份 |
| `/admin` 及其全部子路径的直接请求 | 跳转登录 | HTTP 403，无后台内容 | 继续页面路由 |
| 浏览器内进入后台 | 跳转登录 | 无权限页面 | 继续页面路由 |
| `/api/v1/auth/me` | 401 | 当前账户 | 当前账户 |
| 已实现的 `/api/v1/admin/*` | 401 | 403 | 执行业务校验 |

Start 请求中间件在 SSR 前向 Go 查询会话；客户端导航通过 Start server function 再查询当前身份。Start 仅按当前请求转发 Cookie，不持有管理员通用凭据。API 每次从数据库读取当前账户状态和角色，客户端 role 字段不参与授权。Start server function 另配置框架 CSRF 中间件。页面、身份和管理接口都禁止缓存。

角色/禁用状态改变时撤销该账户全部会话和重置链接；已经打开的页面不会推送关闭，但下一次请求会被拒绝。允许多个管理员，不限制为单管理员。平台管理权不赋予跨账户读取私有画布和素材的权限；这些业务 API 尚未实现，必须在后续功能中增加 user_id 归属检查。

## 会话与请求防护

- Argon2id：19 MiB 内存、2 次迭代、并行度 1、16 字节随机盐、32 字节哈希；每个 API 进程最多同时执行 4 个密码哈希，限制内存峰值。
- 256-bit 随机会话令牌；PostgreSQL 保存 SHA-256 哈希，固定 7 天过期，不在浏览器持久化存储 JWT。
- Cookie：`HttpOnly`、`SameSite=Lax`、`Path=/`、不设 Domain；`PUBLIC_URL` 为 HTTPS 时设 `Secure`。除 localhost/loopback 外，PUBLIC_URL 必须为 HTTPS。
- 所有账户/管理写请求要求 `Origin` 与 `PUBLIC_URL` 完全一致，同时使用 JSON 和 `X-OpenGenCanvas-Request: 1`；不开放 CORS。登录和登出也受同样保护。
- 登录与改密表单声明 POST，服务端初始 HTML 禁用凭据输入和提交，React 接管后才启用。页面沿用受同源校验保护的 JSON 提交。
- 请求体最多 8 KiB，拒绝未知 JSON 字段；日志不包含请求体、Cookie、密码、令牌或邮件内容。
- PostgreSQL 共享限流窗口 15 分钟：登录每来源 IP 60 次、每邮箱 10 次；找回每 IP 10 次、每邮箱实际处理最多 3 次；兑换重置链接每 IP 30 次；改密码每账户 10 次。没有永久锁定，窗口到期恢复。成功登录时清理过期会话、链接和限流记录；高流量公开部署后需增加周期清理与网关限流。
- Go 默认不信任转发头。通过 `TRUSTED_PROXIES` 显式列出可信代理 IP/CIDR；代理应覆盖客户端伪造的转发头。Compose 仅信任私有容器网络段，Go 不发布外部端口。自定义网络应收紧为实际网关范围。
- SSR 的 `API_INTERNAL_URL` 仅用于服务器访问 Go。开发时浏览器代理由 `API_PROXY_TARGET` 控制。更改页面端口或域名时同步修改 `PUBLIC_URL`；生产页面与 `/api` 需要同域网关。

## 数据与验证

Goose `00002_accounts.sql` 新增 `users`、`sessions`、`password_tokens`、`auth_limits`，既有诊断和 River 表不变，不运行 AutoMigrate。角色、状态和过期判断均在 Go/PostgreSQL 执行。

Goose `00069_user_permission_version.sql` 给现有账户和新账户设置初始 `users.permission_version=1`。权限变更事务及重新启用已禁用管理员的 CLI 恢复会递增该字段。先迁移数据库，再同步更新 Go API 和管理端，旧管理端的无版本权限写入会被拒绝。

```sh
make test-auth
```

需要本机 Python 3、`psql`、Go 和允许创建数据库的开发连接（Python 仅为测试脚本，不是应用部署依赖）。脚本创建随机命名独立库、执行带 race 检查的账户与 River 测试，结束后删除测试库，不在开发库中创建测试账户。普通 `go test ./...` 不配置 TEST_DATABASE_URL 时跳过集成测试。

集成测试覆盖并发初始化、CSRF、伪造角色、Cookie 属性、当前身份隔离、普通用户访问管理 API、最后管理员保护、禁用/降权/修改密码/CLI 恢复后的旧会话拒绝、并发重置仅成功一次、过期链接/会话和跨进程共享限流。SMTP 服务在集成测试中使用本地替身；另有本地 TLS SMTP 传输测试及明文回退拒绝测试，不向真实邮箱发送测试邮件。

参考：[OWASP 密码存储](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html)、[Start 中间件](https://tanstack.com/start/latest/docs/framework/react/guide/middleware)、[go-mail](https://github.com/wneessen/go-mail)。


## Google 登录（2026-11-12）

可选 GIS 按钮与 One Tap 已接入。用户先用现有账户登录并明确绑定，之后 Google `sub` 映射到原账户，继续使用本地 Session 和原角色；不按邮箱合并，不创建新账户。解绑原子撤销全部本地 Session，原密码保留。配置、数据库、CSRF/nonce、接口与验证范围见 [Google 登录](google-sign-in.md)。
