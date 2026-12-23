# Agent 外部委托首版验收（2026-11-03）

本页保留初版手动执行的历史记录。当前无需网页确认的行为与验收见 [外部自动执行更新](agent-external-execution.md)。

## 已通过

- `pnpm format`、最终 `pnpm check`：格式、lint、类型、107 个 Web 测试文件（541 项）、9 项 Node runtime 测试与生产构建通过。开始检查时遇到现有 media-assets 测试的 lint 问题，最终检查时已不再出现；本次未修改该测试。
- `go test ./...`、`go vet ./...` 通过；未设置 TEST_DATABASE_URL 的数据库用例会跳过，不能把这一项称为真实数据库验证。
- `GIN_MODE=release python3 tests/integration/test-connectors.py`：在新建的独立 PostgreSQL 数据库执行 Goose 全部迁移，通过 `-race`、真实 River、正式 HTTP 路由、官方 MCP SDK 客户端和已编译 Node/Pi runtime。最新一轮完整委托/画布验证约 19 秒，只有供应商 HTTP 为模拟。
- 前端新增 4 项针对性测试：只读发现与显式授权/撤销请求、错误向上传递、不可靠授权数据禁止保存、提交期间禁止重复决定及失败反馈。
- `git diff --check` 通过。

## 真实数据库、队列和协议

1. 注册与连接测试不调用供应商。拒绝授权不建立 grant；授权决定有登录、Origin 和自定义头保护，重复决定不能创建第二份授权。
2. S256 PKCE 验证、精确资源和客户端绑定；错误 verifier/资源/客户端不会消耗可合法兑换的授权码，成功兑换后不能重放。
3. 通过官方 MCP 客户端读取 8 个工具、提交任务、查询原 requestId、恢复问题、读取产物并停止运行；额外 automatic 权限字段不能通过 schema 验证。另测 2025-11-25 旧客户端初始化路径。
4. 同账户重复同输入只产生一个 Run 和一个 River 作业；改变输入返回冲突。外部会话归属写入失败时，Run、会话/消息和 River 作业同事务回滚。
5. 其他账户及同账户另一份授权不能读取、继续、回答、停止或获取原会话产物。agent:read 不能启动任务。Cookie 或 URL 中的 Token 不能替代 Authorization Bearer。
6. 问题回答在同 Run 恢复、同 requestId 的重复回答幂等；完整草稿已持久化。公开查询没有供应商密钥、模型私有推理或检查点。
7. 授权画布须属于当前账户，选择其他账户画布被拒绝；上下文只返回已授权画布。画布任务先读取再提出新增文本操作，等待原页面批准。待批准时节点数仍为零，查询返回 requiresOpenPage 和原会话定位链接；无正式回执的 applied 请求被拒绝。取得正式页面租约、通过正式 batch API 保存、确认回执后，同一 Run 恢复并成功，数据库内只有一个预期文本节点。
8. Refresh Token 轮换并检测重放，重放撤销整份授权；账户入口撤销和修改密码后 Access Token 不再有效。日志没有外部令牌或供应商密钥。

## 浏览器

使用独立测试库、测试 Go 后端 8097 和正式 Start/Vite 路由 3037；未修改现有业务数据库或重启现有业务服务。浏览器使用正式登录，未注入绕过授权接口。独立模拟 OAuth 客户端接收回调并实际完成授权码/令牌兑换。

- 未登录进入授权链接 → 登录页保留严格站内 returnTo → 登录后回到原请求。
- 授权页显示真实客户端、注册回调、执行费用权限和画布选择；点击授权后真实 OAuth 回调/令牌交换成功，回到连接列表。
- 列表出现新连接；复制公开 MCP 地址显示成功，撤销后该行消失。
- 390px 窄屏无横向溢出；实测标题、字段、按钮均为 14px，图标按钮沿用至少 32px 的 Beui 控件。
- axe WCAG2A/2AA：连接页 0 violation、0 incomplete；授权页 0 violation、1 incomplete（关闭状态 Select 的 ARIA 引用需人工核对）。没有修改共享 Select 的交互；未做实体手机验收。

忽略目录中的截图：`.runtime/agent-connectors/consent.png`、`connections-mobile.png`、`connections-desktop.png`。浏览器测试数据由测试脚本整体删除，不保留外部 Token。

## 未通过与未验证

额外执行了全量 `tests/integration/test-auth.py`，该套件未通过，不能称为全仓数据库验收成功。最新日志中 Connector 用例通过；失败包括 `TestChatConfigurationMigrationPreservesMedia` 的旧迁移 pgvector 类型缺失，以及 `TestDirectorTasksIntegration` 对全库 river_job 数量的断言。后者未清理的故障注入触发器继续使图片、重绘、存储等后续用例失败。本次不改写这些无关用例。详见忽略的 `.runtime/agent-connectors-full-integration-final.log`。

未进行真实供应商付费请求，也未完成 Claude Code、Claude、ChatGPT 品牌客户端的实际登录兼容性验收；已验证的是官方 MCP SDK 的真实 HTTP 协议客户端与真实浏览器 OAuth 客户端。需要公网 HTTPS 的云端客户端接入尚未部署验收。

首版的画布写入仍需要打开正式编辑器与人工确认；没有实现关闭页面后的画布写入、自动媒体批准、品牌客户端一键唤起或应用目录上架。部署需要显式执行 Goose 00036 迁移、重新构建并重启 Go/Web，详见 [接入合同](../agent-connectors.md)。
