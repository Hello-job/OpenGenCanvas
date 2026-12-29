# Google 登录与账号绑定

2026-11-12：Google Identity Services 按钮与 One Tap 已接入。官网结构、文案和媒体沿用原复刻；One Tap 是浏览器浮层，不增加官网区块。

## 配置与启用

| 设置 | 权威来源与存储 | 默认与校验 | 保存、生效与消费 |
| --- | --- | --- | --- |
| `GOOGLE_CLIENT_ID` | Google Cloud Web OAuth 客户端；部署环境变量，本地忽略的 `.env` | 默认空，表示关闭；非空须为完整 `数字-标识.apps.googleusercontent.com`，最多 256 字符 | 修改环境后重启 Go API；`config.Load` 校验，`auth.ConfigureGoogle` 初始化验证器，`auth/options` 只公开 Client ID |
| `PUBLIC_URL` | 既有服务端配置 | 继续使用现有合法 origin 校验 | 决定 CSRF origin、Session 与 challenge Cookie 的 Secure 属性。本地默认主页为 `http://127.0.0.1:3030`，独立预览使用 `http://localhost:3032` |

先运行正式 `opengencanvas migrate`，再启动 API。Goose `00061_google_login.sql` 增加身份与 challenge 表，启动 readiness 检查其列；不使用 AutoMigrate。Compose 已向 API 传递可选 Client ID。Client ID 是公开标识，本流程不需要 Client Secret、Google Access Token 或 Refresh Token。

Google 控制台的“已获授权的 JavaScript 来源”须包含实际页面 origin；localhost、127.0.0.1、不同端口分别配置，生产使用实际 HTTPS origin。本实现采用 JavaScript credential 回调，不使用服务端 OAuth redirect URI。

## 账户范围与流程

1. 用户先用已有邮箱密码登录，在 `/account` 的“账号管理”中点击 Google 按钮明确绑定。
2. Go 以 Google `sub` 唯一关联现有用户，一名用户只绑定一个 Google 身份。相同邮箱不自动合并，不开放注册，不创建本地账户。
3. 未登录 OpenGenCanvas 时，打开官网根路径 `/` 即请求 Google One Tap。旧地址 `/home` 永久跳转到 `/`。已有本地会话时，首页显示工作台入口。已绑定的账号也可在 `/login` 点击 Google 按钮登录，默认进入 `/workbench`。
4. 退出或修改密码后回到登录页时，Google 登录由按钮触发。在同一标签页返回主页仍会请求账号选择，须由用户确认。Google 会话、浏览器的第三方登录设置和关闭提示后的冷却期共同决定原生弹层是否出现。
5. 解除绑定在事务中删除身份、绑定 challenge 及该用户全部本地 Session，完成后重新登录；原邮箱密码和既有 MCP 授权保留。

登录页保留受校验的 `returnTo`。Google 校验错误、未绑定、冲突与不可用分别返回真实错误；失败不自动重复提交，用户可重试。读取绑定失败时不展示可写配置。绑定或解绑提交期间使用已有页面导航保护。

## 接口与存储

契约权威为 `packages/contracts/openapi.yaml`，类型由 `pnpm contracts` 生成。

| 接口 | 权限与结果 |
| --- | --- |
| `GET /api/v1/auth/options` | 公开返回 `googleClientId`，未配置时为空；注册继续关闭 |
| `POST /api/v1/auth/google/challenge` | `intent=login` 可匿名；`bind` 必须有有效本地 Session；返回公开 nonce，另设 HttpOnly challenge Cookie |
| `POST /api/v1/auth/google/login` | Google credential + challenge Cookie；仅已有绑定可创建本地 Session |
| `GET /api/v1/auth/google/link` | 登录后读取自身绑定状态和邮箱 |
| `POST /api/v1/auth/google/link` | 登录后提交 credential；核对 challenge 对应用户和当前 Session，禁止占用其他用户身份 |
| `DELETE /api/v1/auth/google/link` | 登录后解除自身绑定并撤销本地 Session |

所有写接口继承 JSON、精确 Origin 和 `X-OpenGenCanvas-Request` 校验；Google challenge／登录／绑定写入另有数据库限流。`google_identities` 只存 subject、用户 ID、Google 邮箱与创建时间。`google_auth_challenges` 只存 token/nonce 摘要、用途、绑定用户/Session 摘要和 5 分钟期限；不持久化 Google credential。

nonce 由随机 HttpOnly Cookie 的领域隔离 SHA-256 派生。同浏览器、同用途和绑定 Session 的未过期 challenge 可复用，期限不顺延；Web Locks 串行创建初始 Cookie，防止多标签页覆盖。旧算法、不同用途或过期 challenge 不复用。服务端从不依赖前端锁授权。

Google 官方 Go `idtoken.Validator` 验证签名和 audience，业务层再检查 Google issuer、到期时间、签发时间、nonce、subject 和已验证邮箱。仅从官方固定公钥地址读取签名密钥，不把 credential 发到 tokeninfo。nonce 消费、身份写入或 Session 创建处于同一 GORM 事务；写入失败回滚，重放最多成功一次。解绑和 Session 撤销也原子提交。

Cookie 使用 HttpOnly、SameSite=Lax、路径 `/api/v1/auth`，HTTPS 时启用 Secure；退出取消当前 challenge。浏览器仅存退出后的布尔标志，不存 token 或 nonce。认证页 Referrer-Policy 为 `strict-origin-when-cross-origin` 以支持 GIS，本应用其他页面继续 `no-referrer`。

验证范围见 [验收记录](verification/google-sign-in.md)。官方依据：[GIS JavaScript API](https://developers.google.com/identity/gsi/web/reference/js-reference)、[ID token 验证](https://developers.google.com/identity/gsi/web/guides/verify-google-id-token)、[自动登录条件](https://developers.google.com/identity/gsi/web/guides/automatic-sign-in-sign-out)、[Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/LockManager/request)。
