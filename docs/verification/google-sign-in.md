# Google 登录验收（2026-11-12）

范围：Google 按钮、显式绑定、One Tap、退出保护、现有邀请制账号。没有变更官网区块和媒体，也没有执行生成或供应商付费操作。

## 静态与构建

- OpenAPI 生成 TypeScript 契约；改动前端 Oxfmt／Oxlint、Web 类型检查与生产构建通过。
- Go auth/config/accounts/cmd 定向测试与 auth/config/accounts/HTTP 黑盒包 vet 通过；Go 可读性检查保留原基线，不新增豁免。
- GoogleSignIn 与 AccountControls 共 7 项前端测试通过。覆盖配置关闭/已登录不请求 SDK、服务端 nonce、单次回调、显式绑定、错误/手动重试、退出后不自动选择。

## 真实 PostgreSQL 与模拟 Google

运行 `python3 tests/integration/test-google-auth.py`。每组创建独立 `opengencanvas_auth_test_*` 数据库，运行正式 Goose 后执行 `-race`，结束仅清理本次创建的数据库。Google 测试使用真实官方 Go 验证器和测试 RSA 签名，公钥 HTTP transport 替换为测试固定 JWKS；生产代码没有验证绕过。

- `TestGoogleIntegration`：同邮箱不创建/合并用户；错误签名、audience、issuer、过期、未来 iat、nonce、未验证邮箱拒绝；绑定必须匹配有效 Session；唯一归属冲突回滚；并发重放只创建一个 Session；禁用账号拒绝；Session 写入失败回滚 nonce；解绑失败回滚身份；解绑撤销 Session 并保留密码。
- 补充多标签页场景：复用同一有效 challenge/nonce，不延长服务端期限，不存明文；不同用途必须重新签发。修改后定向 `--auth-only` 通过。
- `TestGoogleHTTPIntegration`：正式导出 HTTP 路由，真实数据库，覆盖配置、CSRF、匿名绑定拒绝、安全 Cookie、无 credential 泄漏的错误、退出清理、关闭配置。
- 原 `TestAccountsIntegration` 8 个场景通过，覆盖权限、邀请、禁用、重置密码、SMTP、退出和数据库限流。

运行日志位于忽略目录 `output/opengencanvas-website/google-*.log`。以上模拟 Google，不等同真实 Google 授权验证。

## 本地真实浏览器

3032 使用自己的 8089 API 与原数据库配置，启用用户提供的完整 Client ID 并迁移至 61；3030/8088 恢复其原配置。正式 `/account` 成功加载 Google 官方 iframe 按钮，真实 Google 返回完成身份绑定，页面显示绑定邮箱与解除绑定操作，浏览器无 error/warn。

首次退出再登录暴露多标签页 challenge 覆盖，已据此补充复用与初始创建串行保护。修复后在两个同时打开的登录页中，从原页选择已绑定 Google 账号，真实 `POST /api/v1/auth/google/login` 成功并返回工作台；随后正式 `/account` 仍显示绑定邮箱。无需输入本地密码。退出后的当前标签页没有立即自动进入；新登录页按钮能识别既有 Google 账号。最终截图：`output/opengencanvas-website/google-account-bound.png`。重新登录导航过程中 Google SDK 曾产生一次 FedCM AbortError（提示被取消），登录仍成功；最终账号页未加载新的登录 prompt。

尚未验证：生产域名/HTTPS、其他浏览器、首次未授权 Google 账号、Google 撤销授权后的回访，以及浏览器允许条件下完全无点击的 One Tap 自动进入。

## 2026-11-20 主页提示

- 在 `http://localhost:3032/home` 和带有本标签页退出标记的 `http://localhost:3032/` 打开正式主页。两次匿名访问均取得真实 API 的 challenge，Google SDK 与 Google 状态请求均返回 200。
- 默认主页 `http://127.0.0.1:3030` 最初返回 Google 的 `origin_mismatch`。经项目用户授权，已在 OpenGenCanvas 实际使用的 Web OAuth 客户端添加并回读这一条 JavaScript 来源。随后在 Chrome 直接打开默认主页，已看到原生「使用 google.com 账号登录 127.0.0.1」账号选择提示。此次验收止于弹窗出现。
- GoogleSignIn 的 5 项组件测试、改动文件的格式与 lint、Web 类型检查通过。组件测试覆盖退出后主页请求提示、关闭自动选择，以及用户确认后才提交凭据。
