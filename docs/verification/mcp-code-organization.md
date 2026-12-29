# MCP 代码组织（2026-11-04）

## 范围与结构

按用户要求整理 MCP/OAuth 接入代码和长行格式。协议装配集中在 `apps/server/internal/connectors/mcp`，分为 Server、Streamable HTTP/Bearer 传输、OAuth 发现元信息、通用工具检查与错误处理、能力目录、画布工具和任务工具。包对外只暴露 `NewHandler` 与 `RegisterMetadata`，工具注册与错误映射保持私有。

原 `connectors/oauth.go` 按授权流程、令牌交换及验证、连接管理拆分；原 `connectors/agent.go` 按委托写入、公开结果、会话及产物读取拆分。现有 `Service`、`Delegator`、数据类型及方法的公开调用方式保留。`httpapi/connectors.go` 继续组装正式路由、网页账号权限、Origin、限流与请求大小约束，OAuth 公共端点的 HTTP 解析单独位于 `connector_oauth.go`，复用原严格 JSON 解析及错误响应。

依赖方向为 `httpapi → connectors/mcp → connectors → agent/canvas`。没有新增抽象接口、依赖、数据库迁移或前端控件；未改 Agent 执行器、队列、配额、画布租约及保存实现。JSON/结构体字面量、查询链、参数和工具说明按语义分行，并运行 `gofmt`。

## 验证

- 整理前 `go test ./internal/connectors ./internal/httpapi` 通过，整理后定向测试通过。
- `pnpm format` 和完整 `make check` 通过：格式、lint、类型、126 个 Web 文件中的625项测试、Agent/Scene runtime 测试、生产构建，以及 Go 全包 test/vet。
- `python3 tests/integration/test-connectors.py` 通过，测试创建并清理独立 `opengencanvas_auth_test_*` PostgreSQL，运行所有 Goose 迁移、真实 River 队列与 Node runtime，启用 Go race 检查。供应商 HTTP 为模拟响应，没有调用真实付费供应商。
- 该集成测试覆盖客户端注册、PKCE/资源/回调绑定、授权码重放、刷新令牌轮换与重放撤销、只读/跨账号/跨授权隔离、账号范围切换、任务幂等、问答恢复、图片/批量图片/视频的无网页执行与正式保存、租约冲突、输入变化、节点删除、未知计费结果不重发、结果保存重试不重复生成，以及网页任务仍需确认。
- 静态逐字比对确认9个工具名称、描述及 Server instructions 与整理前一致；公开工具输入字段和 JSON tags 保留。未重启业务服务，未重新授权已有客户端；本轮没有浏览器 UI 变更或新增浏览器验收。

日志与整理前源码副本保存在忽略目录 `.runtime/mcp-structure-*` 和 `.runtime/mcp-structure-20261104/`。目录索引与扩展位置见 [外部客户端委托 Agent](../agent-connectors.md#代码组织)。
