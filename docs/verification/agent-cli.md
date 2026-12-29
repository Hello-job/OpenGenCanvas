# Agent CLI 验收

2026-11-18 · H6c

`make agent-cli` 在 macOS 成功构建 `.runtime/opengencanvas-agent`，终端帮助可用。CLI 包通过 Go vet 和仓库固定版本 golangci-lint，HTTP 黑盒测试包通过 Go vet。

`make install-agent-cli` 在本机安装到 `~/.local/bin`。在仓库外的 `/tmp` 用新 zsh 验证了命令名解析和 `opengencanvas-agent --help`。

```sh
make agent-cli
OPENGENCANVAS_CLI_TEST_BINARY="$PWD/.runtime/opengencanvas-agent" GIN_MODE=release \
  python3 tests/integration/test-connectors.py
```

使用实际 CLI 二进制、正式 Go OAuth/MCP 路由、隔离 PostgreSQL、真实 River 和 Node/Pi，启用 `-race`。模拟模型返回问题和草稿。CLI 场景通过，运行约 11 秒。

- 原 OAuth 动态注册、授权确认、PKCE 交换和本机回调可用。错误的 state 或 issuer 返回 400。
- 当前账号只看到有权读取的画布。只读授权可查询模型，执行请求被拒绝。两个授权之间的任务读取保持隔离。
- CLI 打印请求 ID 并返回已接受任务。相同请求恢复原 Run，内容变化收到 `agent_session_changed`。原请求 ID 可找回同一 Run 及待回答问题。
- 用户回答后原 Run 继续执行并成功。CLI 能读取该会话和持久草稿。另一轮从 JSON 提交，在等待输入时用 `stop` 停止。
- 本地凭据文件为 `0600`。令牌刷新后仍能查询原任务，刷新令牌已轮换。`logout` 清理本地授权并使服务端令牌失效。

OAuth 同意通过正式 HTTP 端点完成，浏览器页面交互、Linux 运行、真实供应商及目标部署实例联调待验证。[使用说明](../agent-connectors.md#opengencanvas-cli)

## 终端交互会话

H6d。原入口直接启动时只显示帮助，每轮提问需单独调用 `run`。现在默认进入交互对话，同一进程可追问，`/new` 和独立进程应建立与上段聊天分开的会话。

- 实际 CLI 集成测试覆盖裸命令启动、会话内回答选项、第二轮模型输入包含上轮消息、`/new` 后模型输入缺少上段聊天及 `chat` 新进程的相同隔离行为。PostgreSQL 核对四轮任务落在三个不同会话，同一会话的两轮分别为第 1 和第 2 轮。扩展后的 CLI 用例通过，耗时约 27 秒。
- 本机伪终端验证裸命令提示符、`/help`、`/new`、`/exit` 和等待输入时的 `Ctrl+C`。
- 现有一次性命令的 JSON 回执、OAuth 与撤销场景同轮通过。Go vet 和 CLI lint 通过。
- 已将交互版安装到本机 `~/.local/bin`，从仓库外裸启动显示提示符，`/exit` 正常返回。

## 终端增量正文

H6e。交互终端原先等到运行完成或暂停才显示回复。现在生成期间每约 750 毫秒读取 MCP 快照，将已生成的公开正文追加到终端。

- 扩展实际 CLI 集成用例。模拟模型发出首段后停住，终端读到首段且 PostgreSQL 中 Run 仍为 `running` 时才释放后半段。真实 OAuth/MCP、PostgreSQL、River 和 Node/Pi 链路通过，最终正文连续，`/status` 无重复，私有推理没有出现在终端。
- CLI 定向单元测试覆盖快照增长、重复、临时变短、从预览过渡到分块回执、新运行清零和终端控制字符过滤。Go vet 与定向 lint 通过。

## 终端服务端推流

H6f。打开交互终端并提交一条需要分段返回的回复，原客户端每 750 毫秒查询任务快照。现在 Go API 监听已提交的 `agent_events`，在 SSE 连接上发送正文片段，断开后依据 `Last-Event-ID` 补齐。

- `OPENGENCANVAS_CLI_TEST_BINARY="$PWD/.runtime/opengencanvas-agent" GIN_MODE=release python3 tests/integration/test-connectors.py` 通过。正式 OAuth/MCP 和 SSE 路由使用隔离 PostgreSQL、River 和 Node/Pi，模型响应为模拟。模型暂停时终端提前显示首段，首段刷新后测试主动断开 HTTP。CLI 重连发送游标，继续显示后半段，整轮只有一次自动终态查询，用户手动 `/status` 另计。PostgreSQL 运行态期间任务状态查询为零。
- 正式 SSE 路由验证 Cookie 单独访问返回 401，其他 OAuth 授权返回 404，非法和超前游标分别返回 400 和 409。终端正文测试覆盖推送与最终保存文本去重及终端控制字符过滤。
- 生成了对应的 OpenAPI TypeScript 契约。Go CLI、连接器测试和相关包 Go vet 通过，后端与 CLI 构建成功。
- 2026-11-18 已在本机业务数据库执行 Goose `00067`、`00068`，核对新增的三个验收表及 `agent_media_requests.image_acceptance` 列。构建 Node runtime 和 Go，空闲时重新启动原 `127.0.0.1:8088` 的 Go API/River Worker，`127.0.0.1:3030` 网关探针返回 `ready`。
- `make install-agent-cli` 更新 `~/.local/bin/opengencanvas-agent`，在仓库外访问本机目录返回 `runEventStream=true`。正式网关匿名访问 SSE 返回 401。使用 CLI 的原 OAuth 授权回放一个已完成 Run 得到 8 个有序正文事件及 `succeeded`，携带首段 `Last-Event-ID` 重连后收到剩余 7 段及终态。本机证据来自既有任务回放，生成期间的即时推送由上面的隔离测试验证。
