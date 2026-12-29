# 外部客户端委托 Agent

当前采用远程 MCP：客户端将创作任务委托给 OpenGenCanvas 已有 Agent，由 Go 接受任务、River 调度、Node/Pi 执行。MCP 仅负责协议适配，不另建执行器、任务队列或会话权威数据。

## 代码组织

后端接入代码集中在 `apps/server/internal/connectors`，MCP 协议适配独立在其 `mcp/` 子目录；HTTP 入口继续复用 `internal/httpapi` 的账号中间件、请求解析及错误响应。依赖方向为 `httpapi → connectors/mcp → connectors → agent/canvas`，业务层不依赖 MCP SDK。

```text
apps/server/internal/
├── connectors/
│   ├── oauth.go             # OAuth 数据类型、权限常量与基础校验
│   ├── authorization.go     # 客户端注册、授权请求、用户同意与授权码
│   ├── tokens.go            # 令牌交换、刷新轮换、验证与令牌撤销
│   ├── connections.go       # 连接列表、账号范围升级、授权撤销与有效性检查
│   ├── delegation.go        # 任务提交、幂等、授权事务、停止与问答
│   ├── results.go           # 任务公开结果、媒体保存状态与查看链接
│   ├── sessions.go          # 本次连接的会话与产物读取
│   ├── canvases.go          # 授权范围内的画布查询及上下文
│   └── mcp/
│       ├── server.go        # MCP Server 创建、说明与工具分组装配
│       ├── transport.go     # Streamable HTTP 与 Bearer 认证适配
│       ├── metadata.go      # OAuth 资源及授权服务发现元信息
│       ├── tools.go         # 工具注册、权限检查与公开错误映射
│       ├── tools_catalog.go # 模型、技能及媒体能力查询
│       ├── tools_canvases.go # 画布列表及上下文工具
│       └── tools_runs.go    # 任务、问答、停止、会话及产物工具
└── httpapi/
    ├── connectors/
    │   ├── routes.go       # 路由组装、网页连接管理、Origin 和限流
    │   └── oauth.go        # OAuth 公共端点及 HTTP 请求解析
    └── __test__/           # 独立 HTTP 黑盒/集成测试
```

修改元信息看 `mcp/metadata.go`；修改工具描述和参数看对应 `tools_*.go`；修改账号授权或令牌规则看 `authorization.go`、`tokens.go`、`connections.go`。现有工具仍委托原 Agent/画布业务，不把业务规则复制进 MCP 工具。新增内部 Agent 能力如能通过现有委托合同使用，不必新增 MCP 工具；新增外部可调用动作时，再维护工具合同与权限检查。

HTTP 测试独立放入 `httpapi/__test__`，正式路由、OAuth、MCP 和真实数据库回归由 `internal/httpapi/__test__/connectors_integration_test.go` 及 `tests/integration/test-connectors.py` 覆盖。Go 源码使用 `gofmt`，长 JSON、结构体与查询链按语义分行；工具说明保持原字符串内容和 JSON Schema，结构整理不改变公开接口或数据库表。 本次整理与回归结果见 [MCP 代码组织验收](verification/mcp-code-organization.md)。

## 接入

部署后 MCP 地址为 `${PUBLIC_URL}/api/v1/mcp`，可在「账户 → Agent 连接」复制。外部云端客户端需要能访问此 HTTPS 地址及同域 `/.well-known/*`；本机 CLI 可使用 loopback HTTP。开发环境 Nitro 和生产 Caddy 都已转发发现元数据。

可编辑画布右上角的插头「连接 Agent」打开客户端入口弹窗。支持 ChatGPT、Claude、WorkBuddy 和通用 MCP 配置，ChatGPT 统一提供桌面与网页入口；真实地址从已有登录保护的连接 API 读取，读取失败或地址含凭据/查询串时不开放复制和打开。提示词携带画布 ID、名称（仅业务数据）及服务端 PUBLIC_URL 对应的画布地址，要求客户端先读取能力和画布，再等待用户指令，不自动发送、生成或修改。

ChatGPT 桌面和 Claude 桌面使用官方支持的预填链接；ChatGPT 网页版/WorkBuddy 采用打开网站并复制提示词，不声明未验证的原生唤起或自动连接。主面板按客户端说明连接授权、继续画布和创作步骤，直接展示可复制的 MCP 地址；详细命令、JSON 配置和文档放在按需打开的帮助中。本机地址会显示相应客户端的网络限制，云端连接需公网可达的 HTTPS 服务。已有账号授权仍由原 OAuth 流程建立，打开弹窗或客户端不代表已授权。

弹窗不抢占或释放编辑权限。需要外部写入时，可点击「保存并返回工作台」，由原保存控制器完成 flush、核对无脏数据，再经原路由离开流程释放编辑租约；失败保留弹窗和真实错误。复制/打开本身不改变画布。外部任务仍遵守正式 owner、租约和 revision 规则。

以 Claude Code 为例，将下面的地址替换为实际部署地址：

```sh
claude mcp add --transport http opengencanvas https://your-domain.example/api/v1/mcp
```

Codex CLI 和桌面端可共用配置。本机开发环境可使用 `http://localhost:3030/api/v1/mcp`：

```sh
codex mcp add opengencanvas --url http://localhost:3030/api/v1/mcp
codex mcp login opengencanvas --oauth-client-registration dcr --scopes agent:read,agent:run
```

若添加时已完成授权，无需再次 login。若服务器尚未更新导致注册返回 HTTP 400，更新并重启 Go 后只需重试 login，已有服务器配置无需重加。注册接受 Codex 的 `application_type: native`（以及 `web`）；该元数据只描述客户端，不改变 HTTPS/loopback 回调、公共客户端认证或 PKCE 规则。授权后在桌面端重启 MCP 连接，再进行只读工具测试。

在客户端完成 OAuth 登录。OpenGenCanvas 登录后显示客户端名称、已注册回调地址与账号权限；只有点击授权才建立连接。新的账号授权允许外部读取自己账号内的画布，执行授权还允许运行 Agent、生成所选媒体并修改/保存这些画布。聊天中指定画布名称或链接，由客户端查询 `list_canvases` 得到 ID，再在读取和启动工具中传入 `canvasId`；换画布不需要重新授权。重名时需用户明确选择，不能猜测。拒绝会返回原客户端，不产生授权或生成请求。

旧连接保留原独立会话/单画布范围。在 `/connections` 点击该连接的「授权账号」可明确扩大到自己的画布；原令牌继续有效，不需要重新进行 OAuth 登录。升级不增加 `agent:run`，也不会将旧 manual 执行权限升级为 automatic。之后在客户端重启 MCP 连接以刷新工具列表，后续切换画布都在聊天内完成。

首版支持能够进行公共客户端动态注册（DCR）、Authorization Code + S256 PKCE、OAuth 资源指示及 Streamable HTTP 的客户端。官方 Go MCP SDK 精确锁定 `v1.8.0`，使用无状态 HTTP/JSON 响应，协议处理及旧版本兼容由 SDK 负责。尚未实现 CIMD 客户端元数据 URL、浏览器跨域 CORS、客户端目录上架或各品牌一键唤起链接。Claude Code、Claude 和 ChatGPT 品牌客户端的实际登录兼容性需要分别验证；不能据协议集成测试宣称这些品牌客户端均已通过。

参考：[MCP 传输](https://modelcontextprotocol.io/specification/latest/basic/transports)、[MCP 授权](https://modelcontextprotocol.io/specification/latest/basic/authorization)、[Go SDK](https://github.com/modelcontextprotocol/go-sdk/tree/v1.8.0)、[Claude Code MCP](https://code.claude.com/docs/en/mcp)。

## OpenGenCanvas CLI

`opengencanvas-agent` 可在 macOS 和 Linux 从源码安装，通过正式 MCP 入口委托现有 Agent。`make install-agent-cli` 默认安装到 `~/.local/bin`，将该目录加入 `PATH` 后可在任意目录运行。可用 `AGENT_CLI_BIN_DIR` 指定其他 `PATH` 目录。开发时可用 `make agent-cli` 单独构建到 `.runtime/`。

使用已经运行的 OpenGenCanvas 实例，执行任务前需启用至少一个 Agent 模型。

```sh
make install-agent-cli
# 本地开发默认使用 http://127.0.0.1:3030
# 连接部署实例时，设置为该实例的 PUBLIC_URL 或完整 MCP 地址
# export OPENGENCANVAS_URL=https://opengencanvas.example
opengencanvas-agent login
opengencanvas-agent
```

`login` 会打印授权链接，在运行 CLI 的同一台机器上用浏览器打开并完成 OpenGenCanvas 授权。默认申请读取及执行权限，`login --read-only` 只申请读取权限。OAuth 回调绑定本机随机端口，同时校验 state、issuer 和 S256 PKCE。`logout` 在服务端撤销该连接后清理本地凭据。重新授权会建立新连接，CLI 的会话和产物访问仍限于原授权。 [RFC 8252](https://www.rfc-editor.org/rfc/rfc8252) · [RFC 7636](https://www.rfc-editor.org/rfc/rfc7636) · [RFC 9207](https://www.rfc-editor.org/rfc/rfc9207)

在 `>` 后直接输入消息，按回车提交。当前会话可连续追问，仍由 OpenGenCanvas 服务端执行。`opengencanvas-agent`、`opengencanvas-agent chat` 和 `/new` 都会进入新对话，第一次发送时创建独立会话。生成中的公开正文通过 SSE 推到终端。连接断开时，客户端携带 `Last-Event-ID` 重连并补齐尚未显示的片段。服务端确认这一轮结束或暂停后，CLI 读取一次正式结果，显示追问和产物。同一终端用 `/status` 核对原请求，`/stop` 请求停止，`/help` 查看命令，`/exit`、`Ctrl+D` 或 `Ctrl+C` 回到 shell。

新版交互 CLI 提交前检查 `list_agent_capabilities.runEventStream`。启用时同时更新 Go API、Agent Worker 和 CLI。推流本身复用已有 `agent_events` 表和 OAuth 授权，使用独立 PostgreSQL 监听连接接收同事务提交通知，再从事件日志按游标读取并发送。SSE 路径为 `/api/v1/connectors/runs/{requestId}/stream`，正文只对原授权可见，每轮最多 64 KiB。保活检查授权与连接状态，任务更新由提交事件触发。相关协议见 [PostgreSQL LISTEN](https://www.postgresql.org/docs/current/sql-listen.html)、[PostgreSQL NOTIFY](https://www.postgresql.org/docs/current/sql-notify.html)和 [SSE 规范](https://html.spec.whatwg.org/multipage/server-sent-events.html)。

### 单次命令与脚本

`run` 和查询命令把 JSON 写到 stdout，授权链接、请求 ID 和错误写到 stderr。`run` 默认选择目录中第一个启用的模型，也可用 `--model` 和 `--model-revision` 指定模型及修订。使用 `--canvas ID` 指定目标画布，`--session ID --revision N` 继续同一连接的会话，`N` 取自 `status` 返回的 `sessionRevision`。`run -` 从 stdin 读取提示词。选技能、图片/视频模型和选区时，可将下方 `start_agent_run` 合同的完整 JSON 传给 `run --input`，其中 `requestId` 由调用方提供。

```sh
opengencanvas-agent models
opengencanvas-agent canvases --query "商品图"
opengencanvas-agent run --wait "为这款产品写三条不同风格的广告文案"
opengencanvas-agent status --request-id REQUEST_ID
opengencanvas-agent status --wait RUN_ID
opengencanvas-agent sessions
opengencanvas-agent artifact ARTIFACT_ID
opengencanvas-agent stop RUN_ID
```

`--wait` 在成功、失败或需要人工处理时输出最新结果并结束。退出码 `0` 表示运行成功，退出码 `1` 时查看 stderr，有返回结果时可从 JSON 的 `run.status`、`run.errorCode` 和 `interactions` 确认原因。`Ctrl+C` 取消本地等待，停止服务端任务使用 `stop`。有待回答问题时，将新 `requestId`、问题的 `interactionId` 和 `revision`（作为 `expectedRevision`）与 `answers` 按 `answer_agent_question` 的合同以 JSON 传给 `answer`，随后可再次使用 `status --wait`。

`run` 提交前打印 `requestId`，使用提示词参数时也打印所选模型 ID 和修订。响应丢失时先用 `status --request-id` 核对。确需重提交时，使用相同请求 ID、原模型 ID 和版本及原参数，或者重用原 JSON 请求。CLI 不自动重发提交，模型和会话修订冲突由服务端返回。

CLI 按服务 origin 保存各自的 OAuth 凭据，默认目录由系统用户配置路径和 `opengencanvas-agent` 子目录组成，`OPENGENCANVAS_AGENT_CONFIG_DIR` 可指定其他私有目录。凭据文件权限为 `0600`，目录为 `0700`，令牌仅通过 HTTPS 或本机 HTTP 与已配置实例交换。刷新串行处理并原子落盘，刷新结果无法确认时会要求重新授权。服务端权限、配额和资源归属沿用下方合同。

## 工具合同

工具输入 JSON Schema 由 Go 类型与官方 SDK 生成，以 `tools/list` 为准；网页管理 API 同步在 `packages/contracts/openapi.yaml` 与生成的 TypeScript 契约中。

| 工具 | 行为 |
| --- | --- |
| `list_agent_capabilities` | 启用的 Agent/媒体模型、当前修订和公开技能；不返回供应商配置或密钥，不触发生成 |
| `list_canvases` | 在授权范围内查找自己账号的画布；可传 query 名称关键词与 offset，每页最多 50 项，返回 nextOffset/hasMore；旧单画布授权只返回该画布，独立会话授权返回空列表 |
| `get_project_context` | 通过 canvasId 读取画布的已保存 revision、名称和节点摘要，100 项分页；账号授权未传目标时返回未选择画布；旧单画布授权可省略 ID；不返回未保存草稿、素材地址或凭据 |
| `start_agent_run` | 新建或继续本次授权的会话；必须传 UUID requestId、模型 ID/修订、正文及 expectedRevision；canvasId 指定当次目标，省略时延续该会话上一轮目标（新会话默认独立），空字符串明确切换为独立会话；可选择技能、图像/视频模型和选区 |
| `get_agent_run` | 按 runId 或原 requestId 读取公开进度、问题、产物摘要、媒体状态/素材 ID/saved、冻结的 canvasId、sessionRevision 与 openUrl；两个 ID 恰选其一，链接始终指向原 Run 的画布 |
| `answer_agent_question` | 提交用户真实回答；requestId、interactionId、expectedRevision、answers 沿用原问答合同，在原运行中恢复 |
| `stop_agent_run` | 请求停止原运行；已接受媒体任务仍独立追踪 |
| `get_agent_artifact` | 读取本次授权会话中的已保存草稿 |
| `list_agent_sessions` | 恢复本次授权创建的会话及其最新 canvasId，按 ID 每页 50 项 |

提交后的 Run 表示接受成功，不能据此声称任务完成。查询 `queued/running/waiting_input/waiting_approval/waiting_external`；`succeeded` 才是完成，`blocked/failed/interrupted/uncertain` 等状态保留原错误与恢复语义。查询为只读，`pollAfterSeconds=3` 只是建议查询间隔，不会自动触发后台订阅或恢复任务。

同一账户原 requestId 与相同输入只恢复原任务；不同输入为冲突。丢失响应复用同一 requestId 和原请求体，客户端不能为了重试生成新编号。查询可用原 requestId 找回已接受任务。模型/技能修订冲突不静默改写；继续会话时使用返回的 sessionRevision。读取公开文本最多 64 KiB，截断时 `textTruncated=true`；完整创作交付应使用持久产物。隐藏推理、检查点、供应商凭据与内部工具输入不返回外部客户端。

## 授权与存储

| 设置/数据 | 权威来源与存储 | 默认值、范围与生效 |
| --- | --- | --- |
| 服务地址 | 既有 PUBLIC_URL 配置 | 既有默认 loopback；远程部署必须使用实际 HTTPS origin，重启生效；用于元数据、resource 和回跳 |
| 读取权限 | 用户确认的 `agent_oauth_grants.scope` | `agent:read`；会话仍限本次连接；画布按 account_access/canvas_id 和当前 owner 验证 |
| 执行权限 | 同上 | `agent:run` 自动包含 read；运行使用既有模型调用预算和账户配额，新授权直接执行所选媒体及画布操作，仍受冻结预算限制 |
| 账号画布范围 | 用户确认的 `agent_oauth_grants.account_access` | 数据库默认 false 保留旧边界；新授权页面显式发送 true；账号页可明确升级，保存即对原令牌生效；只开放自己拥有的画布，消费模块为 MCP 查找/读取/任务接受，真实数据库测试验证越权和回滚 |
| 旧画布范围 | `agent_oauth_grants.canvas_id` | account_access=false 时保留原独立/单画布规则；非空必须属于当前账户；升级账号范围时同事务置空，数据库约束禁止同时设置账号和单画布范围 |
| 自动执行授权 | agent_oauth_grants.automatic_execution | 旧授权默认 false；新 OAuth 确认依据 agent:run 写入 true，保存即生效，由委托接受事务校验；刷新不升级 |
| 执行主体 | agent_runs.execution_source | 默认 web，外部接受事务写 connector 并冻结；仅内部 Go Input 可设置，不能由 HTTP JSON 修改；供协调器与浏览器写入归属消费 |
| 授权请求 | `agent_oauth_requests` | 10 分钟、一次性确认；只读 GET 不授权 |
| 授权码 | `agent_oauth_codes` | 1 分钟、一次性；只存 SHA-256，绑定 grant、回调和 S256 challenge |
| Access Token | `agent_oauth_tokens` | 最长 1 小时且不超过 grant 到期；只存 SHA-256，每次请求检查账户和撤销状态 |
| Refresh Token | 同上 | 随授权最长 30 天，每次刷新轮换；旧刷新令牌重放撤销整个授权；只存 SHA-256 |
| 会话来源 | `agent_external_sessions` | session_id → grant_id，与接受任务和 River 作业同事务保存 |
| 模型与任务规则 | 原管理配置及 Run 执行快照 | 沿用现有权限、模型修订、预算、并发、未知计费结果不重发规则 |

Goose `00036_agent_connectors.sql` 管理接入表，`00038_external_agent_execution.sql` 增加 automatic_execution 与 execution_source，`00041_agent_account_access.sql` 增加 account_access 和范围约束。两个权限标记的旧值默认 false，历史 Run 默认 web，避免静默扩大权限。旧 manual 连接发起新自动任务前仍需新执行授权；账号资源范围可以通过连接页单独扩大，不重新登录、不增加执行权限。刷新令牌不会升级权限。用户在 `/connections` 可查看并撤销连接。修改密码、管理员重置/恢复、停用账户同步撤销外部授权。正常网页退出不撤销外部授权；连接有独立有效期。撤销立即拒绝新请求，已接受任务保留原快照，可在 OpenGenCanvas 内停止。

外部 Bearer 令牌不能用于原 Cookie API；原网页 Cookie 也不能代替 MCP Token。授权页决定和撤销仍要求登录 Cookie、精确 Origin、自定义请求头。MCP 验证每个请求的 Token、scope、资源归属；同账户的两个不同授权也不能互读对方会话。认证失败返回 HTTP 401/403；业务失败按 MCP `isError` 返回有界错误码，不序列化内部数据库/上游错误。

OAuth 接口支持注册、授权、令牌交换/刷新及撤销。注册仅接受 HTTPS 或 loopback HTTP 的精确回调 URI，无任意外部 URL 抓取。MCP 浏览器 Origin 仅允许 PUBLIC_URL；外部服务器/CLI 无 Origin 可访问。不把 Access/Refresh Token 放进 URL、日志、浏览器存储或界面；OAuth 回调授权码遵守标准，仅一次性且受 PKCE 保护。

## 自动执行与保存边界

新授权的外部任务固定 `permissionMode=automatic`；`execution_source=connector` 由 Go 在接受事务中写入，不能从网页 JSON 或模型工具参数伪造。生成仍只由用户主动提交需求触发，连接、读取目录和保存不会额外创建计费请求。原网页任务保留原 manual/automatic 规则，不启用服务端画布执行器。历史已接受任务继续按原快照执行，不自动升级。

账号权限不代替资源归属检查。启动任务仍由正式 canvas 读取在接受事务中校验 owner；运行快照固定这次的 canvasId 和输入。会话后续切换画布不会改变旧任务、生成请求、保存目标或查看链接。省略 canvasId 的已接受请求重放依据原 Run 解析目标，不受会话后续切换或授权范围升级影响；改变同一 requestId 的目标返回冲突。

Go 执行协调器在工具提案提交后、持久等待轮询时处理外部操作：使用以 runId 为身份的短租约，经正式 canvas.Save 保存提案、核对保存回执，并在同事务提交媒体任务和 River 作业。批量准备及提交失败整体回滚。事务完成即释放租约，不在生成期间占住画布，也不自动抢占其他页面的有效租约。

生成 Worker 继续只负责供应商请求和文件/素材归档。归档完成后，协调器重新锁定同一画布，检查 owner、租约代次、当前 revision、节点存在性、last_task_id、模型/修订、有效提示词/参数与参考素材，再以原媒体请求 ID 作为保存 requestId 绑定素材并更新引用索引。结果保存失败可由原轮询作业重试，不重复生成；只在正式结果保存后恢复原 Agent Run 并报告成功。画布中只存素材 ID，没有第二份可写文档。

浏览器的全画布 Agent 保存桥接不消费 server-owned 提案或媒体请求；任务响应中的 canvasWriteOwner=server 阻止常规任务轮询再次把媒体结果写回画布。浏览器可读取已经持久化的结果，但不是外部运行的保存执行者。

画布被其他页面编辑、节点被删除/替换、输入改变或存在较新任务时，运行以明确的 external_canvas_conflict 阻断；不覆盖输入、不重建节点、不自动接管或重发计费请求。其他可识别的配置/配额问题返回 external_execution_blocked。已有素材保留；未知计费 POST 维持 uncertain，不能当作成功或自动重发。停止 Agent 后已接受媒体任务仍独立追踪，停止不会再继续修改画布。

独立会话没有指定画布时，媒体归档为账户素材；选择了画布时自动保存到该画布。查询的 media 数组返回任务状态、素材 ID 和 saved，不把需 Cookie 的素材地址伪装成外部可直接访问的 URL。openUrl 供可选查看，不是审批入口；新外部运行的 requiresOpenPage=false。客户端内嵌媒体预览、跨客户端参考文件导入仍属于后续能力。

## 验证与部署

```sh
make migrate
pnpm build
# 重启 Go 与 Web，并确保 PUBLIC_URL 和代理路由一致
python3 tests/integration/test-connectors.py
# 同时回归原网页生成/审批流程
python3 tests/integration/test-connectors.py --with-web-regression
```

测试脚本只在独立的 `opengencanvas_auth_test_*` PostgreSQL 数据库运行，结束删除测试库。真实数据库、River 与 Node runtime 都参与，只有供应商 HTTP 被模拟；测试覆盖 OAuth PKCE/资源/客户端绑定、拒绝和重复确认、授权码重放、令牌轮换重放、跨账户/跨授权隔离、只读权限、任务幂等、事务回滚、问答原 Run 恢复、持久产物、公开内容脱敏与撤销；并覆盖无网页的图片/批量图片/视频生成及自动入画布、并发租约冲突、输入变更/节点删除保护、未知计费结果与网页人工确认回归。未提供生产鉴权绕过。

可设置 `CONNECTOR_UI_FIXTURE_ADDR=127.0.0.1:8097` 和 `CONNECTOR_UI_PUBLIC_URL=http://127.0.0.1:3037` 启动限时浏览器测试后端；它仍使用正式路由和授权，模拟供应商仅在 Go 测试中存在。前端设置 API_PROXY_TARGET/API_INTERNAL_URL 指向该测试后端，使用独立端口，避免操作现有业务数据库。当前自动执行验收见 [外部执行验收](verification/agent-external-execution.md)，初版记录保留在 `docs/verification/agent-connectors.md`。
