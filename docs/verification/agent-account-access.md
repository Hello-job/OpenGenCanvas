# Agent 账号画布授权（2026-11-03）

## 行为

OAuth 授权资源范围与单次任务目标分开。新授权页面明确授予账号画布权限，不再要求选择单个画布。客户端使用 `list_canvases` 按名称查找，再传 `canvasId` 读取或启动任务；同一连接可操作自己的不同画布。重名由用户确定目标，不能猜测。

Goose 00041 新增 `agent_oauth_grants.account_access`（默认 false）及其与 canvas_id 互斥的约束。旧授权保持原范围，连接页「授权账号」通过登录、Origin、自定义请求头保护的正式 API 明确升级，原令牌继续使用。升级不改变 `agent:read`/`agent:run` 或 automatic_execution，不为其他连接开放会话。

每个接受的 Run 固定画布上下文。继续会话可指定新目标，省略则延续该会话上次目标；新会话省略为独立会话，空字符串明确切换为独立会话。恢复已接受的省略目标请求使用原 Run 快照，不根据会话后续目标重算；同一 requestId 改成另一个画布返回冲突。结果查询和查看链接同样使用 Run 的原目标。

## 已通过

- `pnpm format`、`pnpm check`：113 个 Web 测试文件、559 项测试，Node runtime 测试及生产构建通过。
- `go test ./...`、`go vet ./...` 通过；数据库测试的实际运行单列如下，不将跳过视为数据库验证。
- `GIN_MODE=release python3 tests/integration/test-connectors.py`：隔离真实 PostgreSQL、全部 Goose 迁移、真实 River、Node/Pi、正式 HTTP/MCP 与 `-race`，最终约 55 秒通过。供应商 HTTP 均为模拟。
- 同一账号授权通过工具查找和读取两张画布，并通过正式 Agent/画布保存路径写入两张画布；跨账户的查询/提交被拒绝，不创建 Run。
- 名称关键词中的 `%` 按字面匹配；分页稳定；非法 ID/offset 拒绝。旧独立和单画布范围不因部署扩大。
- 同一会话切换画布、继承当前目标、切回独立会话、恢复旧请求均通过。旧 Run 和 openUrl 不跟随会话变更；账号范围升级后仍可恢复旧单画布 Run。
- 升级接口拒绝未登录、缺少 CSRF、其他账号和撤销后的连接。注入真实数据库写入失败时返回错误，原资源范围保持不变；成功升级可立即用旧 Access Token 读取新增范围，只读 grant 仍不能启动任务。撤销立即生效。
- 同一套连接器回归继续覆盖无网页的图片、批量图片、视频生成与 canonical canvas 保存、租约冲突、输入改变、节点删除、未知计费结果不重试、结果保存失败后恢复，以及普通网页任务仍等待原审批。
- 前端验证账号授权不再依赖画布列表，失败读取禁止授权；旧连接升级必须点击，提交立即禁用重复/撤销操作，失败保留旧范围和真实错误，成功重新读取保存状态。

## 正式路由浏览器

新增仅在 Go 测试中启用的 `TestConnectorAccountBrowserFixture`，要求独立 `opengencanvas_auth_test_*` 数据库和显式环境变量。使用正式 Start 页面 3037、测试 API 8097，以及真实密码登录、OAuth PKCE、一次性授权码交换。没有生产鉴权绕过。

已完成：

- 新授权页显示账号读取/写入权限，没有画布选择控件。点击授权后真实回调兑换令牌，确认 account_access=true，并回到连接页。
- 旧独立授权显示「授权账号」，点击后真实保存；两条连接都从服务端读为账号范围，刷新仍保留。
- 390px 视口无横向溢出，操作文字为 14px；复用 Beui Button 小尺寸，命中区至少 32px。连接页 axe WCAG2A/2AA 为 0 violation、0 incomplete。

测试浏览器、API、Start 进程和临时数据库均已清理。运行产物在忽略的 `.runtime/agent-account-*`。

## 本地部署与边界

确认本地没有排队/运行中的 Agent 和媒体请求后，保留原运行环境，应用 Goose 00041 并重启本地 Go API；3030 的 Web 开发路由使用本次源码。没有自动修改用户已有授权范围；已有连接需在连接页点击一次「授权账号」，之后换画布不再授权。

更新后用真实 Codex CLI 和已有用户授权，只调用新的 `list_canvases` 和 `get_project_context`，两项均成功，进程 exit 0。当前旧独立授权仍返回 accountAccess=false 和空画布列表，验证升级前未静默扩大权限。没有修改用户 Codex 配置或代点账号授权。

未执行真实供应商付费生成，没有用本轮权限改动声称付费生成或云端品牌客户端全面兼容。账号范围只涵盖当前实现中由用户拥有的画布，不新增管理员配置、凭据或跨连接会话读取权限。

## 额外网页回归的失败

额外执行 `test-connectors.py --with-web-regression` 时，`TestAgentMediaIntegration/atomic_concurrent_media_batch/uncertain` 未通过：最初在读取媒体状态时返回 `invalid_image_generation`。随后在新建隔离库单独运行这一既有网页用例，仍在 35 秒流程等待处超时。该用例不经连接器授权路径，本次没有修改其业务模块或测试。

因此不能将本轮称为全量真实数据库网页生成回归通过。账号范围及连接器的最终完整集成测试、普通网页审批的连接器回归、常规 `pnpm check`/Go 检查已分别通过。日志为 `.runtime/agent-account-access-integration.log`（初次失败）、`agent-account-web-uncertain-regression.log`（隔离复现）和 `agent-account-access-integration-final.log`（最终连接器通过）。
