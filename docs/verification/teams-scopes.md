# 团队与 Scope 第一阶段验收

日期：2026-11-03。实现范围与使用方式见 [团队与 Scope](../teams-scopes.md)。

## 静态、单元及构建

- `pnpm format`、`pnpm check` 通过：格式、Oxlint、TypeScript、119 个 Web 测试文件共 587 项测试、Agent/Scene runtime 测试及生产构建。
- `go test ./...`、`go vet ./...` 通过；没有 TEST_DATABASE_URL 时数据库集成项会跳过，不能据此宣称数据库验证通过。
- `pnpm contracts` 重生成合同，追加画布显式 scope 查询参数后再次通过 TypeScript 检查。
- `git diff --check` 通过。没有新增依赖或修改原登录协议。

## 真实 PostgreSQL

`python3 tests/integration/test-teams.py` 为每个顶层 fixture 单独创建、最终删除 `opengencanvas_auth_test_*` 数据库，并使用 `-race`。三组均通过：

1. 原 `TestAccountsIntegration`：初始化、账户创建与密码设置、会话、CSRF、管理员边界、禁用／角色撤销、恢复与重置、改密／退出、共享限流。
2. `TestTeamsIntegration`：重复迁移与创建恢复、未知字段及 CSRF 拦截、平台管理员不能读取其他团队、个人／团队 scope 隔离；目标绑定邀请、并发接受幂等、角色越权防护、CAS 及并发修改；审计失败导致邀请和版本整体回滚；移除失权、旧邀请不能重新加入、成员代次递增；读事务权限锁阻挡并发移除；个人画布隔离、显式团队资源门禁、空／重复 scope 拒绝；转交、撤销／过期／拒绝邀请、归档恢复和禁用账号。
3. `TestTeamsMigrationBackfillsPersonalScopes`：执行嵌入的真实 00042 Up，在已有账号上回填个人 scope，保留原画布 owner；错误 scope 标识受数据库约束拒绝。临时 schema 随事务回滚。

同时尝试原 `tests/integration/test-auth.py` 完整集成脚本，**未全部通过**。该脚本在同一数据库运行多组业务 fixture：旧聊天配置迁移报 `type vector does not exist`；连接器批量生成、目录／密钥及任务计数相关项也失败。团队测试在该轮通过。本次没有更改这些业务实现或掩盖失败；本阶段回归改用逐组独立库的 `test-teams.py`，记录位于忽略目录 `.runtime/teams-integration.log` 和 `.runtime/teams-isolated.log`。

## 正式页面浏览器

使用独立测试 PostgreSQL、正式 Gin 认证 handler 和正式 Start 路由，通过邮箱密码登录两个隔离浏览器会话；无鉴权绕过。覆盖：

- 未登录访问 `/teams` 跳转登录，原工作台可读取个人画布。
- 负责人从 `/teams` 创建团队，详情页持久化后可重新加载。
- 填写现有账号邮箱并选择查看者发出邀请，对方在自己的团队页接受并进入；查看者没有邀请、转交、移除或角色编辑入口。
- 负责人将成员改为编辑者，版本化写入成功；成员主动退出后返回团队页，团队入口消失。
- 负责人归档后邀请及角色编辑入口关闭，恢复后重新开放。
- 窄屏 390×844：页面 scrollWidth 为 390，标题可读，成员表独立横向滚动；标题文字 14px，最小可见按钮高 32px。
- 浏览器没有运行错误；axe WCAG 2A/2AA 检查 0 项违规，关闭状态 Select 的 ARIA 关联留有一项人工检查提示，Select 展开、选择及关闭实测正常。未做实体触屏测试。

初次可选浏览器测试服务器在长会话结束后触发 Go 默认 10 分钟超时；已将独立脚本的 UI 模式设置为 30 分钟，覆盖临时服务器 25 分钟上限。使用修正后的入口再次通过真实登录和团队列表，随后通过结束标记关闭，三组测试最终正常退出且测试库删除；日志为 `.runtime/teams-ui-final.log`。此问题属于验收服务器生命周期，没有修改生产超时或登录逻辑。

截图位于 `.runtime/teams-desktop.png`、`.runtime/teams-mobile.png`。前端测试验证重复提交、409 不重试、显式重载及重载失败后保持暂停；浏览器运行期间 HMR 刷新了成员版本，所以没有将该次正常退出误报为浏览器 409 验收。CAS 的真实数据库及前端状态测试均已通过。

## 当前本地环境

确认 River 无 running/available/pending/retryable/scheduled 任务后，保留原进程完整运行环境与工作目录，应用迁移 42，并优雅重启 Go 服务。没有把环境凭据写入文件或日志。

迁移前后个人画布 ID/owner 摘要一致；全部现有账号都有个人 scope。现有 `http://localhost:3030/teams` 可进入团队管理。API `/api/v1/system/status` 返回 ready，未登录的 `/api/v1/scopes` 返回 401。生成 runtime、存储目录、登录来源与原进程一致。

迁移日志为 `.runtime/teams-live-migrate.log`，当前 Go 服务日志为 `.runtime/teams-live-api.log`。临时浏览器、临时 API/前端服务及隔离测试库在验收后清理。没有向真实供应商发起付费生成，也没有创建真实环境的测试团队或变更已有资源归属。
