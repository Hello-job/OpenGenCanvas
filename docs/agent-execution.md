# Pi 执行与会话接口

**当前合同（2026-10-29）**：真实正文 SSE、持久提问和同 Run 恢复已落地，权威行为见 [Agent 运行与恢复](agent-runtime.md)。下方保留早期接口背景；与当前合同冲突的“仅轮询/不可续跑”等描述已被替代。

2026-10-25。已实现后端执行与持久事件合同；独立 `/agent` 已接入八组核心文字创作技能、历史会话和草稿读取/修改，见 [核心技能接入](creative-skills.md)。推理配置在独立 `/admin/agent` 管理：连接页填写地址、密钥，模型页填写上游型号与兼容参数；底层继续使用现有后台配置存储。`/admin/providers`、`/admin/models` 仅管理图片、视频。

## 画布会话隔离（2026-11-13）

普通 Agent 会话创建时，将 `mediaOptions.context.canvasId`（兼容旧 `mediaOptions.canvas.canvasId`）冻结到 `agent_sessions.canvas_id`；独立聊天为 NULL。会话、首轮运行与 River 作业仍在同一事务提交。后续轮次必须保持原范围，不能跨画布、从独立聊天绑定画布或从画布退回独立聊天；冲突返回 `409 agent_session_canvas_mismatch`。账号权限和画布归属校验仍然执行。

历史列表使用 `GET /api/v1/agent/sessions?canvasId=…&after=…`，分页在服务端过滤后的范围内进行；不传 `canvasId` 仅列出独立聊天，不表示全部历史。读取会话、运行/请求回执、事件/SSE、待办、媒体、画布操作、草稿，以及停止、回答和审批请求均需携带所属 `canvasId` 查询参数；范围不符或省略画布参数返回 404。专用导演台和 Studio 会话沿用已有节点/项目边界，不混入普通 Agent 历史。

前端会话查询缓存按画布区分；确认会话归属后才加载关联内容和订阅事件。画布切换重建对话工作区。未确认提交保存在 `opengencanvas:agent:pending:<user>:canvas:<canvas>`；旧账号级恢复记录仅在请求正文匹配当前画布时搬迁，保留原 requestId 和请求体，不能在另一画布恢复或重发。

部署须先运行 Goose **00063_agent_session_canvas_scope.sql**，再启用新版 API/前端。迁移检查每个会话的全部历史轮次；唯一画布归属自动回填，混用独立聊天/画布、多个画布或非法旧画布 ID 的记录标记 `scope_conflict`，保留数据、退出普通历史列表并禁止续聊，原账号仍可通过无画布的详情接口只读查看。数据库触发器禁止更换或清空已固定的范围；删除画布不会把其历史变成独立聊天。

验证命令：`python3 tests/integration/test-agent-session-scope.py`。可用 `--browser` 启动隔离数据库与正式 HTTP 路由夹具；前端使用 `API_INTERNAL_URL=http://127.0.0.1:18191 API_PROXY_TARGET=http://127.0.0.1:18191 pnpm --filter @opengencanvas/web exec vite --host 127.0.0.1 --port 3038`。夹具不启动 Worker、不请求供应商；真实数据库/队列入队验收不等于真实模型生成通过。

## 使用与部署

1. `pnpm install --frozen-lockfile`，运行 `make migrate` 应用 Goose 00008、00010（执行事件）、00011（创作技能）及仓库后续迁移。升级保留现有图片、视频配置和图片任务；不使用 AutoMigrate。
2. `make api` 会构建 `apps/agent-runtime`，为 Go 配置编译后的入口。直接运行 Go 二进制时，先 `pnpm --filter @opengencanvas/agent-runtime build`，设置 `AGENT_RUNTIME_PATH` 为 `dist/index.js` 的绝对路径，`AGENT_NODE_BIN` 默认为 `node`。需要 Node 24（包最低版本 22.19.0）。变量改变后重启 Go。
3. Docker 服务端镜像包含 Go、Node 24 和锁定的 Pi 1.4.0；默认入口已设置。留空 `AGENT_RUNTIME_PATH` 可关闭新运行；历史接口仍可读。路径和 Node 可执行文件是运维配置，用户请求不能指定。
4. 在 `/admin/agent?tab=connections` 新增 OpenAI 兼容连接，填写 HTTPS 根地址、API key；在 `/admin/agent?tab=models` 新增模型并选择该连接，填写账户可用的上游型号。DeepSeek 选择高级设置里的 **DeepSeek** 兼容预设，按型号官方文档填写上下文、最大输出和能力依据，启用连接与模型。不硬编码、不自动替换上游型号。
5. `GET /api/v1/agent/models` 返回公开模型 ID、名称、修订及运行配置是否可用。当前目录仅开放已启用的 DeepSeek 兼容模型，前端固定展示 DeepSeek、无切换入口，新会话采用排序首项。`available` 代表本地执行配置齐备且目录包含 DeepSeek，不代表密钥有效或真实供应商测试通过。

DeepSeek 默认使用 `max_tokens`；默认思考值 `provider-default` 不主动发送 `thinking` / `reasoning_effort`，保留供应商行为。管理员显式指定已声明的思考值时才发送，DeepSeek 同时发送 `thinking.type=enabled`。私有 `reasoning_content` 由 Pi 保留并在工具往返和后续轮次回传，Go 加密持久化，原始提供商字段不直接返回；2026-10-29 起其文本经限长后单独投影到 `AgentStep.reasoningText`，供会话所有者查看。依据：[DeepSeek 思考模式](https://api-docs.deepseek.com/guides/thinking_mode/)、[工具调用](https://api-docs.deepseek.com/guides/tool_calls/)。型号权限与实际能力以管理员使用的服务为准。

## 接口流程

所有接口位于 `/api/v1/agent`，要求现有登录 Cookie。写操作沿用 Origin、`Content-Type: application/json`、`X-OpenGenCanvas-Request: 1` 检查。返回 `Cache-Control: no-store`，错误只返回稳定代码。

```json
{
  "requestId": "由客户端为这次用户操作创建的 UUID",
  "modelId": "公开 Agent 目录中的 UUID",
  "modelRevision": "公开目录中的 revision",
  "text": "请整理一份短片分镜草稿"
}
```

- `POST /runs` 接受运行，返回 202 和运行记录；首次发送同事务创建会话。继续时额外传 `sessionId` 和 `expectedRevision`，版本取会话当前 revision。一次接受使 revision 加一，完成不再加一。
- `GET /runs/{id}` 查询状态、公开消息和工具/模型步骤。消息在每次供应商响应完成后出现；这一阶段采用轮询，无逐 token SSE 接口。
- 响应未知时用原请求体和原 requestId 重发，或 `GET /requests/{requestId}` 恢复；同账户 ID 改输入返回 409，不创建第二个任务。
- `GET /sessions?after={id}` 按 ID 分页，每页 50；`GET /sessions/{id}` 返回会话与至多 100 轮记录。每个会话首期固定前台模型 ID，要切换型号新建会话；同型号可以在新轮次使用后台新修订。
- `POST /runs/{id}/stop` 取消排队或请求停止执行。停止不承诺撤回已接受的计费请求；网络结果未知仍显示 uncertain，并保留 stopRequested。
- `GET /artifacts/{id}` 授权读取草稿。没有公开任意文件或数据库读取入口。

409 表示会话忙、版本冲突或幂等输入不同；客户端重新读取后由用户决定，不自动更换 requestId 重试。完整类型以 [OpenAPI](../packages/contracts/openapi.yaml) 和生成的 TS 为准。

## 权威数据流

```mermaid
flowchart LR
  Client[已登录 API 调用方] --> Go[Go 会话和权限]
  Go --> PG[(PostgreSQL)]
  Go --> River[River agents 队列]
  River --> Worker[Go Worker]
  Worker <-->|私有 stdin/stdout RPC| Pi[每次运行一个 Node/Pi 进程]
  Worker -->|受控 HTTPS| Model[后台配置的兼容接口]
  Worker --> Tools[Go 业务工具]
  Tools --> PG
```

`agent_sessions`、`agent_runs`、`agent_messages`、`agent_steps`、`agent_artifacts`、`agent_todos` 与只追加的 `agent_events` 是持久存储；Run/Step/Message 是业务权威，事件不形成第二套可写会话文档。接受事务冻结模型/模板修订、连接版本、运行时工具协议版本、有效配置和加密连接快照，和 River job 共用 SQL 事务。River Args 只有 runId。配置停用/修改只影响新接受的运行；已经接受的运行使用原快照。未来升级 Pi/工具协议需更新 runtimeRevision；不匹配的旧排队运行失败关闭，不能拿新协议静默执行旧任务。

Pi 只接收非敏感模型定义、私有会话转录和工具 schema，不接收 API key、自定义认证头或数据库凭据。固定入口通过 `exec.CommandContext` 启动，无 shell；进程环境不继承密钥、代理或 NODE_OPTIONS。它是受信任的执行适配器，不宣称是操作系统沙箱。供应商 URL 和认证只由 Go 组装，复用已有 DNS/IP 固定、公网限制、TLS、无代理与无重定向客户端。

Go 先持久化模型步骤为 sending，再执行 POST；完整 SSE（finish reason + DONE）收完为 received；Pi 解析的 assistant 消息加密提交后为 completed，之后才允许工具执行。公开消息只保留正文及工具调用。供应商响应最多 8 MiB，单次消息检查点最多 512 KiB。上游用量只保留真实返回的 token 数，未返回记 null，不把 Pi 的零成本占位值当作计费信息。

正常成功的轮次进入后续模型上下文。失败/取消/不确定轮次保留可读审计，但不重放残缺的工具消息；其中已提交草稿仍存在，不回滚或重复生成。进程恢复遇到 running 记录标记 interrupted；如果存在 sending/received 模型步骤，标记 uncertain。不会自动重启整个 Agent 循环或重发 POST。用户下一次明确发送是新运行。

## 执行事件与恢复合同（00010）

`GET /runs/{id}/events?after=0&limit=100` 按本 run 的 sequence 升序补读；limit 为 1–100。所有事件与对应状态/副作用同事务提交；持有同一 run 行锁分配 sequence，回滚不会留下可见事件或游标空洞。接口逐次检查登录与归属，不允许客户端写事件；不返回推理正文、上游错误正文、凭据或私有请求头。

接入顺序：先读取 `GET /runs/{id}` 的一致快照（含 `run.eventCursor`），再以该 cursor 查询 events。按 `(runId, sequence)` 去重，分页只能推进到 `nextCursor`，不能直接跳到 `latestCursor`；`hasMore` 为 true 时继续补页。事件是状态事实，工具结果通过 `stepId` 关联快照里的 `steps[].result`，需要新消息/产物时重读快照，并将本地状态与游标一起替换。事件页本身不是一份完整快照。重连不重发执行 POST；未来游标返回 409 后重新读快照。当前不清理事件，旧运行游标从 0 开始，不伪造迁移前历史。

这一版提供轮询补读，**尚未提供 SSE/逐 token 正文传输**。Go 在读取上游流时识别实际 `reasoning_content`/`reasoning` 和 `content` 片段，每个模型步骤最多各记录一次 thinking/responding；没有观察到推理就保持 model。Pi 仍收到完整缓冲响应，工具必须等待 assistant 检查点。浏览器不得把 phase 编造成正文。2026-10-29 起实际思考文本由 `reasoningText` / `reasoning_delta` 单独提供，参见[Agent 流式传输说明](agent-runtime.md#真正的流式传输)。

| 字段/事件 | 语义与来源 |
| --- | --- |
| `run.status` | queued/running 或 succeeded/failed/cancelled/interrupted/uncertain 终态 |
| `run.phase` | queued → starting → model/thinking/responding/tool；停止请求为 stopping，终态为 finished |
| `startedAt/finishedAt` | 服务端实际开始、结束时间；未开始及旧记录未知值为 null，不伪造耗时 |
| `workerAttempt/workerMaxAttempts` | 实际 River delivery 与已提交 claim；最多 3 次（含首次），重试数为 max(0, attempt−1)。连接占满的 snooze 回滚 claim，不算重试 |
| `step.attempt/maxAttempts` | 每个逻辑模型请求/工具调用独立计数；当前均为 1，即自动重试 0 次。模型工具循环的下一轮不是重试 |
| `step.status/outcome` | status 表示请求/检查点状态；outcome 区分 pending/success/error/cancelled/interrupted/uncertain。completed 的工具可能是 error，不能当绿色成功 |
| `step.name/errorCode/result/usage` | 工具名、稳定错误码、公开结果与实际 token；未返回 usage 为 null |
| `run_queued/run_started/run_finished` | 接受、认领和最终处置，与对应状态原子提交 |
| `model_started/model_finished/phase_changed` | 模型步骤与实际观察到的阶段；公开事件不存响应内容 |
| `tool_started/tool_finished` | 持久调用开始和结果。已开始但中断的工具也会收敛到终态；工具结果、草稿、工具消息及结束事件同事务提交 |
| `stop_requested/worker_recovered` | 停止中与进程恢复事实；重复停止或终态重读不增加事件 |

停止排队任务直接 cancelled，执行中先 stopping，再等待本地进程终止；如果有未确认的模型 POST，最终必须为 uncertain，不能声称撤销费用。已经提交的草稿和成功工具不回滚。Worker 恢复 running 任务只记录 interrupted/uncertain，不从提示词重新执行，也不重做已完成工具。

`recoveryAction` 为服务端处置提示：成功/活跃运行 `none`；确定失败、取消或中断 `new_run`（用户另发新 requestId，可创建新会话或按当前 revision 继续）；结果未知 `check_result`（先核对结果及已有产物，不自动重发）。它不是一个可直接调用的恢复命令。本轮不新增自动重试、人工工具重跑或原地续跑接口；429/401/403 仍不重试，Pi maxRetries=0，Go 禁止 HTTP POST 重放。

`rootRunId` 当前等于本 run ID，`agentId=main`；`parentRunId/retryOfRunId` 保留 nullable 的服务端关联位置；taskId 现关联当前 Todo，Step/Event 继承该关联。Todo 通过 get_todo_list/update_todo_list 工具维护，见 [Todo 合同](agent-todos.md)。当前没有子 Agent 调度或跨 run 重试 lineage 写入口，不能让客户端填关联字段自建分支或突破权限/预算。后续计划与子任务事件可沿用该信封扩展，不伪装已有多 Agent 能力。

工具协议修订为 `pi-1.4.0:tools-v2`：Pi schema 预检失败通过 `tool_rejected` RPC 保存脱敏失败回执，并在下一次请求前等待提交。此前接受且冻结旧运行时修订的排队任务升级后会明确失败 `agent_runtime_revision_changed`；不会静默换协议或重放。部署需一起更新 Go 与 Node runtime，先完成 Goose 迁移；本次只在隔离测试库应用迁移，未重启现有服务或修改本地 DeepSeek 配置。

## 工具与边界

| 工具 | 权限与持久化 | 行为 |
| --- | --- | --- |
| `list_available_models` | Go 返回已启用公开媒体/推理目录 | 查询，无计费调用 |
| `get_session_artifact` | 只读当前会话中的草稿，越界返回 artifact_not_found | 不读任意素材、文件或其他会话 |
| `save_creative_draft` | 当前会话、运行归属由 Go 注入；草稿和工具结果同事务 | 保存新文本草稿，返回 artifactId |

工具 schema 由 Go 定义，Pi 预检后 Go 再验证名称、参数、已持久化调用与归属。工具以 runId + toolCallId + 输入哈希去重，串行执行，提交失败不返回成功。跨 assistant 消息重复使用调用 ID 会拒绝，避免产生无法恢复的转录。没有 shell、HTTP 浏览、画布改写、图片/视频生成工具。

固定运行策略首期由代码维护，没有不可消费的后台控件：

| 设置 | 默认/范围 | 生效与验证 |
| --- | --- | --- |
| 活跃运行 | 每会话 1；每账户 20；队列 4 个 worker | 接受事务检查，真实 DB 并发/幂等验证 |
| 连接并发 | 后台 connection.concurrencyLimit（1–32），冻结在运行快照 | Go 跨进程事务锁；按整个运行保守占槽，超过时 River 延后，不发请求 |
| 执行时限 | 每运行 180 秒；每 HTTP 取后台超时与剩余时限较小值 | Go context 取消；停止/停用账户检查间隔 500 ms |
| 循环限制 | 每运行最多 8 个模型 POST、16 次工具 | Go 持久步骤计数；越限失败，不继续计费 |
| 输出 token | min(4096, 后台最大输出, 上下文窗口/4)，至少 1 | Go 覆盖请求字段；输出截断标记失败 |
| 上下文 | 已完成轮次完整恢复；转录最多 1 MiB；JSON 字节预算 + 工具 + 输出预算 + 1024 不超过后台上下文窗口 | 保守限额，超限返回 agent_context_limit；无自动摘要/静默截断 |
| 会话大小 | 最多 100 次接受；输入最多 32 KiB；草稿最多 16000 字符/64 KiB | 超限需新建会话；错误不自动续发 |

未知 POST 无自动重试；只有未开始执行的排队准入可延后。数据库提交失败向 River 传播；恢复时检查已有状态。若基础设施长期不可用导致 River 作业丢弃，需要运维检查运行和作业记录，不能人工把 uncertain 改回 queued 重发。

## 验证记录

- 实际安装的 Pi 1.4.0：验证异步检查点先于工具执行、DeepSeek reasoning 回传、检查点失败阻断工具和后续 POST。
- `tests/integration/test-auth.py`：隔离真实 PostgreSQL + River + Node/Pi，模拟 HTTPS transport；覆盖会话/作业原子提交与失败回滚、幂等与版本、越权、两轮上下文、草稿落库与会话隔离、私有内容加密/公开脱敏、未知 POST 不重发、排队与执行中停止、停用账户、Worker 恢复。同时执行原图片、画布、配置、账户与队列回归。
- 静态检查、类型、单元测试、生产构建与 Go test/vet 由 `make check` 执行。
- 这不是 DeepSeek 真实供应商付费验收；需要在后台配置有效凭据和可用型号后显式调用。创作页面的验证见 [技能验收](verification/creative-skills.md)，当前不会从画布自动触发 Agent。

2026-10-25 增补验收：测试覆盖事件分页/游标/账户隔离、接受事务失败不留事件、工具成功事件失败时草稿和回执一起回滚、实际流在完成前发出阶段事件、重复停止幂等、运行中取消保留未知、Worker 恢复不重发及旧进程迟到响应不改写终态、429 只尝试一次、Pi 参数校验失败持久化并继续会话；迁移测试覆盖旧记录升级、Down 保留历史与再次升级。使用真实隔离 PostgreSQL/River/Node 与模拟上游，未发真实供应商调用。具体运行结果随本次交付记录。

本轮执行结果：隔离数据库 `tests/integration/test-auth.py`（含 race、事件原子性与迁移兼容性）通过；Go 单测/vet、Pi 3 项测试/类型检查/构建及本次 runtime/contracts 格式/lint 通过。全仓 `make check` 已运行，最后一次通过格式检查后，被并行改动中的 `canvas/image/upload/operation.test.ts`、`agent/submission.test.ts`、`services/api/agent.test.ts` 的 lint 阻断，未将全仓检查标记为通过。本轮未修改这些前端测试，也未执行现有数据库迁移、服务重启或真实供应商调用。

后续技能集成复查：上述 lint 阻断已解除，完整 `make check` 和 `make test-auth` 均通过。`/agent` 现在可选择八组技能、恢复会话、读取草稿及继续修改；使用 `GET /skills` 的 skillId/skillRevision，服务端冻结对应指令。页面轮询运行快照展示真实阶段，尚未消费事件流或实现逐 token 输出。验收范围见 [技能验收](verification/creative-skills.md)。

2026-10-25 后续复查：`make check` 和隔离 PostgreSQL/River/Pi 回归现已全部通过，之前的并行前端 lint 阻断已解除。当前本地数据库已为 00011，8088 API 与 3030 代理健康，执行事件接口鉴权正常；本轮复用了并行任务已启动的服务，未重复迁移/重启，也未发真实模型调用。详见 [运行复查记录](verification/agent-events.md)。

2026-10-25：Todo 持久化与两项工具已接入，Goose 00012，工具协议升级为 `pi-1.4.0:tools-v3`。任务状态、产物证据、版本、执行关联及运行终止时的任务收敛规则以 [Todo 合同](agent-todos.md) 为准；上文 tools-v2 部分保留作为事件阶段的历史记录。Agent 页面与多 Agent 调度未随本次改动扩展。

Todo 阶段已同步到本地运行环境（00012 + 新 Go API，前端进程不变）；仅做只读健康/权限检查，没有创建真实 Agent 运行或调用供应商。配置与既有媒体/画布完整摘要保持一致，详见 [Todo 验收](verification/agent-todos.md)。

2026-10-26：工具协议升级为 `pi-1.4.0:tools-v4`，接入媒体提案、手动审批、自动入队和结果查询。Goose 00014、选项默认值、原子事务、归档与取消边界见 [Agent 媒体合同](agent-media.md)。未接入的历史 tools-v3 排队运行按既有版本检查失败关闭；不会用新工具集重放旧运行。DeepSeek 配置未变，无真实供应商调用。

## 2026-11-05：用户思考强度

`AgentChatModel` 公开 `allowedReasoningEfforts` 与 `reasoningEffort`，来源为后台已保存的 `chat_config`，不根据显示名推断能力。Agent 输入框提供支持档位的滑杆；“默认”表示供应商默认（不发送 `reasoning_effort`），重置恢复当前后台默认值。不同模型支持的强度不相同；不支持调节时隐藏入口。

用户选择通过 `AgentRunInput.mediaOptions.reasoningEffort` 发送，合法值为 `provider-default` 或该模型已配置子集中的 `minimal/low/medium/high/xhigh/max`；省略采用后台默认值。Go 在模型修订校验后验证选择，同一事务保存有效值到 `agent_runs.media_options`、`agent_sessions.media_options` 与加密执行快照，不新增表/列及第二份配置。页面未发送选择只存在草稿中，接受后保存；刷新从已授权会话恢复，当前轮执行不受后台后续修改影响。

现有 dispatch 以快照覆盖运行时请求参数，DeepSeek 显式强度同时发送 `thinking.type=enabled`；权限、请求幂等、失效修订拒绝及计费请求不重发逻辑不变。滑杆/重置不创建运行或供应商请求。验证覆盖真实 PostgreSQL、River 作业、Pi 运行时及模拟供应商请求；未执行真实供应商付费验证。

本次验证：组件交互/候选模型测试共 6 项通过；Go 强度及思考流专项测试、相关包 vet 和 Go 可读性检查通过。真实 PostgreSQL 的 `TestAgentMediaIntegration/user_reasoning_strength` 通过，覆盖公开档位、非法值回滚、会话保存、同 requestId 恢复/变更冲突、跨账户拒绝、后台收窄后原快照仍向模拟上游发送 high，且只发送一次请求。正式 `/agent` 浏览器验证选择/提交/刷新恢复、重置、Escape 焦点恢复；控件 14px、按钮/手柄 32px，390px 窄屏弹层无横向溢出，浏览器无运行错误。浏览器运行只验收到接受/排队及读取恢复，模拟上游执行由 Go 专项测试验证。

验证限制：较宽的既有 `single_output_followup/redo` 用例发生超时，后续 revise/retry 因该会话仍忙失败；未修改相关链路。最终 Web 类型检查被工作区其他改动中的 `src/pages/canvas/__tests__/image-history.test.tsx:35` 挡住（素材夹具缺少 byteSize、createdAt），本次文件未报告类型错误；未运行生产构建或全仓库回归。日志与截图保留于 `.runtime/agent-strength/`（忽略目录），临时数据库和浏览器/前端验收进程已清理。

### 工具校验反馈（2026-11-12）

失败工具回执可附带 `details.issues`（`path/rule/message`）与 `details.recoveryHint`，OpenAPI 和生成的 TS 契约同步维护。运行时重新检查本地 schema，仅发送字段路径和规则；服务端按自身工具定义确认路径和规则并生成固定诊断，拒绝未知路径及原始异常。业务状态/草稿关联错误继续由 Go 决定。协议字段为可选扩展，已有成功输入、权限与任务持久化行为保持不变，旧回执仍可读取。

恢复展示由既有调用记录与权威成功结果推导，不把同名工具后续成功、整轮结束或媒体产出成功直接视为前一操作恢复。未解决错误不隐藏，付费生成结果未知不自动重试。验证见 `docs/verification/agent-tool-feedback.md`。
