# Codex MCP 注册兼容性（2026-11-03）

## 原因与修复

本机 `codex-cli 0.159.2` 的 DCR 请求包含 `application_type: native`。注册路由复用严格 JSON 解析器，但结构体未声明该字段，导致返回 HTTP 400 `invalid_input`，尚未进入用户登录或授权。

注册路由现接受可选的 `application_type`，值为 `native` 或 `web`，并在响应中回显。该字段不作为权限或回调安全依据，不新增数据库列；客户端记录仍只持久化已有名称和精确回调。公共客户端 `none`、授权码/刷新授权、HTTPS/loopback 回调、S256 PKCE、resource 及用户授权流程不变。OpenAPI 注册请求和响应、生成的 TypeScript 类型及接入说明同步更新。

## 验证

- 在临时 CODEX_HOME 和本机捕获服务器上取得真实 Codex 注册元数据，没有改动用户的 Codex 配置或凭据。
- `GIN_MODE=release python3 tests/integration/test-connectors.py` 通过，约 67 秒：新建隔离 PostgreSQL、完整 Goose 迁移、正式 HTTP 路由、River、Node/Pi，启用 `-race`。新增用例验证真实 Codex 请求结构、注册记录和响应；非法 application_type、私密客户端认证、client_credentials、隐式响应及非 loopback HTTP 回调仍被拒绝，拒绝请求不写入客户端。其余连接器、权限及外部自动执行回归继续通过。供应商请求全部模拟。
- `pnpm format`、`pnpm check`、`go test ./...`、`go vet ./...` 通过。
- 本地 8088 API 已重新构建并重启，继续使用原 `.env` 的数据库、PUBLIC_URL 和连接配置，运行时入口使用编译后的 Agent runtime。无需迁移。
- 对 `http://localhost:3030/api/v1/mcp` 使用真实 Codex CLI、临时 CODEX_HOME 及 `--no-browser` 登录验证：DCR 成功，授权请求的 PKCE/resource/scope 被接受，HTTP 302 跳转到正式 `/connect/authorize` 页面。随后终止测试客户端并清理仅本次验证创建的未授权客户端和请求。

## 用户授权后的真实 Codex 只读调用

用户自行完成授权后，使用真实 `codex exec --ephemeral` 和已授权配置调用 MCP。仅在该次进程内将 OpenGenCanvas 工具限制为以下三个只读工具，没有修改用户持久配置或读取 OAuth 凭据：

- `list_agent_capabilities` 成功：`available=true`，1 个 Agent 模型（deepseek-v4.1-flash）、39 个媒体模型、81 个技能，`permissionMode=automatic`，`reauthorizationRequired=false`。
- `get_project_context` 成功：`canvasId=null`。当前用户授权为独立会话，没有绑定画布，不存在画布 revision。
- `list_agent_sessions` 成功：首个页面为空（0 个会话）。

Codex 测试进程正常结束（exit 0），服务端对应工具请求 HTTP 200。未调用 `start_agent_run`，未修改画布或触发媒体生成。事件及结果保存在忽略目录的 `.runtime/codex-opengencanvas-smoke-*`。

## 边界与重试

本轮没有代用户登录或建立 grant；用户授权后的真实 Codex 只读调用已通过。尚未用该客户端执行 Agent 任务、写入画布、真实付费生成或云端客户端验证，不能将只读调用视为这些路径通过。

用户失败前的 `mcp add` 已保存服务器配置。服务器更新后直接执行以下命令，在浏览器里登录、选择画布并授权即可，无需重新添加服务器：

```sh
codex mcp login opengencanvas --oauth-client-registration dcr --scopes agent:read,agent:run
```

运行产物位于忽略的 `.runtime/codex-mcp-registration-*.log`；验证过程没有打印 OAuth 授权地址、code、Token 或供应商凭据。
