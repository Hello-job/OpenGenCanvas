# Agent 执行过程与交互方案（分阶段实施）

2026-10-25。范围：只读核对后台已保存配置、仓库实现、已安装 Pi 1.4.0 类型和 Beui 文档/源码展示。未改配置、未安装组件、未修改 Agent 页面、未请求 DeepSeek 模型列表或生成接口。此处保留研究时现状；单 Agent 事件、阶段、结果、尝试计数与取消恢复已随后落实为 Goose 00010，当前实现以 [执行合同](agent-execution.md) 为准。其余“建议”仍为后续设计。

## 1. 当前配置与真实验证边界

本地已保存 1 个启用的 Agent 模型：`deepseek-flash`，显示名“OpenAI 兼容推理”，模型版本 1；关联的 DeepSeek 连接启用且密钥已配置。

| 项目 | 保存值 | 判断与后续建议 |
| --- | --- | --- |
| 兼容预设 | openai-chat-v1 | 与 DeepSeek 专用处理不一致；建议改为 deepseek-chat-v1，确保私有 reasoning_content 在工具往返和后续轮次完整回传。本次不改 |
| 输出字段 | max_completion_tokens | DeepSeek 文档使用 max_tokens；建议与 DeepSeek 预设一起修正，不依赖兼容容错 |
| 上下文窗口 | 10000 | 可作为主动限额，不代表模型实际能力。需区分上游能力和平台运行预算 |
| 输出上限 | 10000 | 实际当前运行只允许 min(4096,10000,10000/4)=2500 tokens；后台值与实际值存在差异 |
| 思考 | provider-default，允许值域为空 | 只表示平台不主动指定；不等于关闭思考。官方当前默认为开启/high |
| 流式用量 | false | 未主动请求流式 usage；不能保证得到 token 数，缺失应显示“未提供”，不能显示 0 费用 |
| 能力依据 | deepseek | 来源不可追溯；建议记录官方文档、核验日期及能力版本 |

上一轮在用户允许时，官方 GET /models 曾返回 HTTP 200，型号为 deepseek-flash、deepseek-v4-pro，context_window=1048576、max_output_tokens=393216。本轮没有重新请求。那次只能证明当时连接鉴权及目录读取通过，真实会话与工具调用尚未验收。

当前平台配置最大输出只允许 131072，执行又固定限制 4096。不能直接把供应商的 393216 填入后台。建议分开建模：供应商能力上限、管理员运行上限、单次有效预算；无需为了接入立即放开平台上限。

DeepSeek 当前要求：带 tools 的后续请求回传完整 reasoning_content。现有专用适配已具备这一能力，但当前选的是 OpenAI 预设；属于优先修正/验证项，尚未通过真实调用证明它实际报错。

依据：[DeepSeek 思考与工具往返](https://api-docs.deepseek.com/guides/thinking_mode/)、[模型目录合同](https://api-docs.deepseek.com/api/list-models/)。

## 2. Pi 链路已经具备的能力

当前数据流：登录调用方 → Go 接受运行并冻结配置 → PostgreSQL 与 River 同事务 → agents Worker → 固定 Node/Pi 子进程 → Go 出站和工具执行 → PostgreSQL → 客户端轮询。

- 后台模型、连接、密钥加密与版本 CAS；公开 Agent/媒体目录隔离。
- 会话、运行、消息、步骤、文本草稿持久化；用户归属、请求幂等、会话版本检查。
- 每个会话一次只能有一个活跃运行；成功历史恢复，失败/取消/不确定的残缺轮次不进入后续上下文。
- 工具：list_available_models、save_creative_draft、get_session_artifact；工具串行执行，落库成功才返回成功，同一 runId/toolCallId/inputHash 去重。
- assistant 检查点先落库，随后才能执行工具；私有推理加密，公开消息只输出正文与工具信息。
- 运行可停止；进程恢复不会自动重发未知的计费 POST。终态区分 succeeded、failed、cancelled、interrupted、uncertain。
- 当前硬限制：运行 180 秒、每运行最多 8 次模型 POST/16 次工具、会话最多 100 轮、历史私有转录最多 1 MiB、账户最多 20 个活跃运行、每个服务实例 agents 队列 4 个 worker。连接并发由数据库协调，不等于多 Agent 编排。

## 3. 还缺的执行能力

| 缺口 | 实际实现与影响 | 建议补齐 |
| --- | --- | --- |
| 实时过程 | Go io.ReadAll 收完 SSE 后一次性交给 Pi；浏览器只能轮询整段结果 | 先交付真实步骤事件，再改造上游→Go→Pi 的增量传输；仅给前端加 SSE 不会让上游真正流起来 |
| Pi 事件桥接 | 库已有 message_update、tool_execution_start/update/end；当前只消费 assistant message_end 做检查点 | 映射公开事件，保留落库先于工具的顺序，不能把所有 Pi 私有事件直接透传 |
| 工具状态 | tool step 在事务完成后才出现，status=completed 也可能 result.isError=true | 拆分执行结束与业务成功；记录开始、结束、错误、耗时、尝试编号和可用操作 |
| 计划 | 没有 plan/task 表，也没有计划更新工具 | 增加服务端持久计划及版本化更新工具；不从聊天正文猜 todo |
| 精确耗时 | createdAt/updatedAt 不足以划分排队、首 token、思考、工具和重试等待 | 记录真实阶段时间；无证据时只称“运行用时” |
| 重试 | 没有公开业务重试策略、尝试记录或 retry 接口 | 定义可重试对象/条件、次数、幂等和已提交副作用处理；再开放按钮 |
| 多 Agent | 当前单 Pi Agent，无父子关系、分派工具或汇总机制 | 后端编排与任务分支合同先落地，再展示树形并行进度 |
| 人工介入 | 无持久化等待输入/批准状态 | 仅在需要此类工具时增加决策记录、资源权限、超时与恢复，不给每个只读工具都弹审批 |
| 预算与可观测性 | 若返回 usage 只保留 prompt/completion/total；Pi cost 全为内部占位 0 | 记录真实用量/未知值、失败分类与模型修订；无价格来源和版本时不显示实际费用 |
| 上下文预算 | 目前用 JSON 字节数与 token 限额做保守比较 | 明确标注为保守估算，后续引入适配计数/预留预算；不能静默裁剪推理与工具配对 |

Pi 仍适合作为模型与工具循环的执行适配器。会话、计划、子任务、预算、重试和权限由 Go Agent 模块维护；不让前端或 Pi 自行决定最终持久状态，也不为每一种 UI 卡片增加单独业务模块。

## 4. Beui 组件选择与需要适配的地方

| 场景 | 已查看的 Beui 组件 | 用法与适配 |
| --- | --- | --- |
| 初始等待 | [Agent Loading States](https://beui.dev/components/agents/loading-states) | 选 ThinkingShimmer/AgentProgress，显示真实阶段与耗时；不使用轮换文案假装执行了阅读、搜索等步骤 |
| 执行记录 | [Agent Activity](https://beui.dev/components/agents/agent-activity) | 作为单轮可折叠时间线；公开源码总状态只有 working/complete，步骤只有 pending/active/complete，需要补失败、等待、停止中和未知状态映射 |
| 工作计划 | [Todo List](https://beui.dev/components/agents/todo-list) | 复用折叠与完成数；现有 pending/in-progress/completed/cancelled 不够，要补 blocked/failed/skipped，并保留变更历史 |
| 工具详情 | [Tool Result](https://beui.dev/components/agents/tool-result) | 展示输入摘要、结果、错误和耗时；onRetry 只是 UI 回调，不能当作已有重试能力 |
| 回答内容 | [Streaming Response](https://beui.dev/components/agents/streaming-response) | 收到真实正文增量才开始展示；已完成文本直接恢复，不重复播放打字动画 |
| 人工选择 | [Approval Card](https://beui.dev/components/agents/approval-card)、[Tool Approval](https://beui.dev/components/agents/tool-approval) | 日后用于确实需要用户决定的操作；当前三个草稿/查询工具不默认增加审批 |
| 多 Agent 明细 | [Beui Pro Agent Traces](https://pro.beui.dev/components/agent-traces) | 参考嵌套 span、耗时和尝试展示；源码受授权限制，本轮仅研究公开展示，未购买或复制 |

Agent Activity、Todo List、Loading States、Streaming Response 的主要依赖与现有 React/motion/lucide/clsx/tailwind-merge 重合。Tool Result 的高亮输出还涉及 shiki；简单文本与草稿先不引入高亮依赖。使用源码前需要核实许可并记录到 docs/ui-components.md；本轮公开页未核验到准确许可证，不能标为 MIT。Chat App 页面抓取超时，未声称已检查其源码。

适配要求：中性深色、14px 文字/图标、至少 32px 命中区；原示例中的 11/12px 辅助字和强调绿色需要调整。复用现有按钮/抽屉/Tooltip。减少动画时关闭 shimmer/滚动数字/布局移动；语义状态依然可见。SSR 不依赖浏览器时钟，计时以服务端起止时间为准。键盘可折叠、触屏可点开；live region 只播报阶段变化，不逐 token 打断。用户滚动阅读历史时不强拉回底部。

## 5. think、todo 与执行记录的职责

这三类信息分别回答：当前处于什么阶段、有哪些工作尚未完成、实际发生了什么。

**思考/工作状态**

- 当前可证实的阶段是排队、模型请求中、执行工具、停止中；还不能准确显示思考起止时间。
- 流式桥接后，以首个 reasoning 增量标记思考阶段，以正文增量/工具调用切换阶段；没有增量证据时只显示“模型处理中”。
- 展示工作摘要，例如“整理分镜要求”“核对已保存草稿”，摘要来自明确的公开进度消息或真实工具事件，不能用计时器生成假步骤。
- 现有私有 reasoning_content 继续加密保留以满足供应商工具往返，不直接变成 UI 日志。模型给用户的简短计划/进度说明是独立公开字段，不是内部推理逐字转储。
- 活跃时展开简短当前状态；成功后折叠为“完成 · 2 次工具调用 · 12 秒”；失败和结果未知保持展开。

**Todo**

- 复杂任务才出现计划；一句普通问答不强制生成清单。通常 3–7 项是展示建议，不是后端硬限制。
- 每项保留 taskId、标题、状态、依赖、负责人 Agent、关联 run/step/artifact、版本和更新时间。
- 建议状态：pending/running/blocked/succeeded/failed/cancelled/skipped。取消、跳过不能计入成功数。
- 模型通过受控 update_plan 工具提交计划更新，Go 校验归属与版本后保存。声明“已保存草稿”必须关联已落库 artifact；子任务完成必须匹配子运行终态。
- 计划是意图，不自动授权执行；新增、重排、取消都有事件。重试沿用 taskId 并增加尝试，不能伪造新任务或删除失败历史。
- 显示“完成 2/4 项”；没有可测量分母时不显示精确百分比或预计完成时间。重规划改变总数需要保留变更说明。

**工具**

- 活跃行显示工具名称、所属任务/Agent、状态和耗时。成功默认收起，错误默认展开。
- 默认展示安全摘要；按需查看脱敏参数、输出与关联草稿，不输出凭据、认证头或私有推理。
- 停止请求先显示“停止中”；已经提交的草稿保留。无法确认供应商是否已处理请求时显示“结果未知”，不能显示“已撤回”。

## 6. 执行事件合同建议

优先扩展现有 Run/Step，不新建平行的可写会话文档。建议统一公开事件字段：eventId、sessionId、rootRunId、runId、parentRunId、agentId、taskId、stepId、attempt、type、occurredAt、payload。

- 状态与业务副作用在同一事务提交事件/outbox；事件是只追加事实，运行/任务快照仍为业务权威，不让浏览器写执行日志。
- 推荐事件：run_queued/started、phase_changed、plan_updated、tool_started/finished、retry_scheduled、child_started/finished、stop_requested、run_finished。
- 最终状态与 phase 分开：running 可处于 thinking/tool/waiting_children/retry_wait；终态保持成功、失败、取消、中断、结果未知。子任务部分完成另有计数与结果，不偷换为总成功。
- 查询先返回快照与同一一致性点的 cursor，再以 after/Last-Event-ID 订阅事件。后台事务内序号分配/提交顺序必须可恢复，不能简单把未提交自增 ID 的空隙视为已经消费。
- SSE 重连只订阅/补读，不重发运行 POST。游标过期返回明确重置指令并重新读快照；所有订阅检查用户归属，退出/停用后断开。
- 文字增量可按 messageId/chunkSeq 批量记录或临时缓存；最终消息检查点是权威。断线恢复没有缓存时显示生成中并等最终消息，不伪造缺失内容、不重复播放旧正文。
- 流式预览不是工具执行授权：仍须完整 assistant 校验与持久化成功后执行工具。Go 的公网出站与私有密钥持有方式不改变。

## 7. 重试次数、等待与恢复

当前 Pi maxRetries=0，Go 禁止 net/http 自动重放 POST；River MaxAttempts=3 是基础设施作业最多 3 次尝试（含首次），不是模型自动重试 3 次。大部分已处理的业务失败记录终态后返回 nil，River 不会继续重跑；已 running 的中断恢复也不会重新开启模型循环。连接满额的 JobSnooze 是排队等待，不算模型尝试。

建议未来分别记录 modelAttempt、toolAttempt、workerAttempt，以及人工重新运行的 lineage。界面明确“第 2 次尝试 / 最多 3 次”，另显示“已重试 1 次”，不把模型第 2 轮工具循环当成重试。

| 情况 | 建议策略（待实现） | 展示/约束 |
| --- | --- | --- |
| GET 轮询或 SSE 断开 | 有界退避重连 | “连接恢复中”；不增加模型执行次数 |
| River 入队/数据库临时故障 | 保持事务原子性与队列有限尝试 | 高级详情显示队列尝试；不能包装成模型重试 |
| 明确返回 429、未接受的请求 | 后续可选最多 2 次自动重试，遵守 Retry-After 与总时限/预算 | 显示原因、倒计时、次数；默认模型重试仍为 0，策略实现后才可打开 |
| 400/401/403 | 不自动重试 | 定位参数/权限/配置，修复后由用户发起新运行 |
| 已发出 POST 后超时、断流、5xx | uncertain，不自动重发 | 显示结果未知与现有产物；用户明确再试时提示可能重复计费 |
| 只读工具临时错误 | 工具声明可重试后，建议最多重试 2 次 | 原 step 的尝试历史；次数受根任务预算约束 |
| 保存草稿等写工具 | 只有证明事务未提交，或复用原幂等键核对回执后才可恢复 | 成功过的副作用不重做；不是统一点击“重跑工具” |
| 工具参数错误后模型修正参数 | 新逻辑调用，记录关联原因 | 不算同参数传输重试，仍消耗模型/工具循环预算 |
| 用户重新运行 | 新 requestId/runId，保存 retryOfRunId 及输入/配置修订 | 不改原失败记录；保留已成功子任务/草稿，明确重跑范围 |

重试预算、输出预算和运行时限归属根任务，子 Agent 或重试不能刷新预算无限执行。超时包括退避等待；取消要终止待执行重试。暂时不要给 Beui onRetry 绑定“重新 POST 原提示词”的通用回调。

## 8. 多 Agent 执行建议

先落地单 Agent 的统一事件/任务/失败语义，再增加主 Agent + 子 Agent 一层编排。方案预留多 Agent 标识，但没有子运行时只显示单 Agent。

- 主 Agent 分解任务并调用受控委派工具；Go 检查权限、预算、依赖、并发后创建子运行，与 River 作业同事务提交。
- 根会话仍遵守一轮用户运行；子运行属于内部执行分支，独立转录和状态，不能直接复用当前 Accept 的公开会话 revision 写法，否则会与同会话活跃限制冲突。
- 子 Agent 接收明确输入、允许工具和可读产物；不复制整个主会话的私有推理或密钥。交付结构化结果/产物引用，主 Agent 再汇总。子任务不能自授予更多权限。
- 建议首期委派深度 1、最多 4 个子任务、并行 2 个；这些是待确认的起始策略，实际并发还须服从连接限额和全局队列容量。
- 父 Agent 等待子任务时必须持久化等待状态并释放 worker/模型连接槽，避免所有槽被父任务占满、子任务无法启动。恢复通过完成事件唤醒，不在占槽的 Pi 进程里忙等。
- 依赖构成无环图；只有上游必要产物成功才启动依赖任务。兄弟任务失败可继续无依赖分支；是否满足总任务完成条件由 required/optional 合同判断，不能简单数绿色勾。
- 子任务失败显示失败分支及可恢复操作；仅重试失败分支，不重跑成功分支。停止根任务级联取消等待、运行和重试，确认所有子任务收敛后再结束；未知计费结果不能降格为取消成功。
- 开始时给子任务预留根预算，完成后结算/释放；根视图汇总叶节点用量，避免把父级汇总再次相加。并行耗时取实际根运行时间，不把子任务时间相加当总耗时。
- 暂不开放画布写入或图片/视频生成工具；后续接入仍走原媒体调度、权限与幂等合同。

展示采用“主任务一行 + 子 Agent 可折叠分支”，每行显示名称、短任务、当前阶段、耗时、尝试次数和产物。正文只展示主 Agent 汇总；子 Agent 的完整工作记录按需展开，不把多个输出同时刷到主对话里。专业 waterfall 放详情页，日常对话保持紧凑。

## 9. 后台策略与前端职责

设置分三处，不能都堆进模型编辑：

| 位置 | 内容 | 保存/生效/消费 |
| --- | --- | --- |
| 连接 | 地址、密钥、超时、并发 | 现有加密存储与 CAS；新运行冻结，Go 出站消费 |
| 模型 | 型号、协议、能力依据、思考模式/强度、模型能力 | 现有 published_models 与版本；新运行冻结，Go/Pi 消费；后续思考模式需增加 provider-default/enabled/disabled 合同，和强度分开 |
| Agent 运行策略（待做） | 时限、输出与循环预算、允许工具、分类重试、多 Agent 数量/深度/并行、等待输入时限 | 建议独立版本化策略；有持久化和消费者后再开放后台控件，新运行保存策略快照 |

Go Agent 模块通过接受运行、读取快照/事件、停止、受控恢复等小接口集中处理规则。Pi 承担模型与工具循环；前端只渲染公开状态和发出用户操作，不推断“成功”、决定自动重试或直接调供应商。

前端后续落点按现有规范：routes 保持入口和权限；pages/agent 编排会话；components/agent 适配 Beui 显示；services/api/agent 与 hooks 管理请求、游标与连接生命周期；公开类型由 OpenAPI 生成。组件不直接绑定 River 数据结构。

## 10. 建议实施顺序与验收

1. **先补单 Agent 执行合同**：步骤结果、时间、公开事件、预算来源、错误/重试分类；保留现有权限、幂等及加密，不改媒体业务。
2. **再验证 DeepSeek 适配**：以后经用户授权修正兼容配置；模拟流覆盖正文/思考/工具往返，再做一轮小额真实验收。当前不执行。
3. **接单 Agent 过程 UI**：Beui Loading/Activity/Tool Result，状态快照与重连；真实增量传输完成后才启用 Streaming Response。
4. **接持久 Todo**：计划更新工具、版本、依赖与产物证据；简单任务不出现空清单。
5. **实现重试与多 Agent**：分支、队列让出资源、根预算、级联停止、局部恢复；最后再扩展审批/媒体工具。

验收不能只看动画：

- 模拟上游：正文/思考阶段、工具失败、429、断流、未知 POST 不重发、输出截断、模型循环耗尽。
- 真实 PostgreSQL/River：事件和副作用原子提交、幂等与版本、计划完成证据、父子预算并发、死锁避免、停止/恢复与历史保留。
- 浏览器正式路由：刷新/重连不重复任务、不丢计划；成功折叠、错误展开；停止中与未知清楚；用户滚动不被抢走；键盘、触屏、14px 和 reduced-motion。
- 后续真实供应商：会话回复→保存草稿→读回草稿→后续轮次引用；核对真实 usage 与加密私有内容，不创建媒体任务。没有有效真实结果前保持“未验证”。

## 仓库证据

- apps/server/internal/models/chat_configuration.go：配置校验与边界。
- apps/server/internal/models/chat_execution.go：目录与模型/连接快照解析。
- apps/server/internal/agent/service.go：接受、会话版本、幂等与 River MaxAttempts。
- apps/server/internal/agent/dispatch.go：输出限额、保守上下文预算、缓冲 SSE、未知 POST。
- apps/server/internal/agent/worker.go：运行时限、并发槽、停止、终态、历史恢复。
- apps/server/internal/agent/tools.go：三个现有工具、检查点、事务与错误结果。
- apps/server/internal/agent/types.go：目前没有 plan/task/parentRun/attempt 模型。
- apps/agent-runtime/src/runtime.ts：串行工具、maxRetries=0、只监听 message_end。
- 已安装 @earendil-works/pi-agent-core 1.4.0 dist/types.d.ts：message_update/tool_execution_start/update/end 事件。
- apps/server/internal/httpapi/agent_integration_test.go、apps/agent-runtime/src/runtime.test.ts：已有模拟上游与真实数据库测试入口；本次未运行测试。
