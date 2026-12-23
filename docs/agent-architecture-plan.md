# 独立 Agent：Pi 选型、会话、模型与工具设计

当前普通 Agent 的画布会话隔离以 [执行合同](agent-execution.md#画布会话隔离2026-11-13) 为准：`agent_sessions.canvas_id` 在创建时固定，历史查询和 HTTP 子资源访问按范围校验，运行入口拒绝跨范围续聊；独立聊天维持独立范围。

日期：2026-10-23。状态：历史设计稿。后端 Pi 执行与会话已落地，Agent 页面尚未接入；当前边界、子进程通信、轮询与运行策略以 [执行说明](agent-execution.md) 为准，下文保留设计时的建议。

用户已确定先走独立 Agent 入口，并进一步确定推理模型先采用 OpenAI 兼容接口，地址、密钥和模型从后台配置。当前只做设计，不安装依赖、不修改业务实现、不迁移数据库、不调用模型。下文除这些已确认方向和既有仓库约束外，均为建议方案。后台字段、兼容预设与接入细节见 [模型配置方案](agent-model-configuration-plan.md)。

## 1. 结论

建议采用 **Pi 的 `pi-agent-core + pi-ai` 作为可替换的 TypeScript 执行内核**，放在独立 Node 运行进程；Go 继续掌握账户、会话持久化、模型配置、执行准入、工具权限和任务调度，PostgreSQL 是唯一权威存储，River 是唯一持久任务队列。

Pi 适合帮助我们完成模型协议、流式解析和工具循环；不能据此把平台身份、持久化、费用控制、画布权限交给一个内存 Agent。首期不用完整 Coding Agent SDK/CLI，也不采用实验性的 `pi-durable`。

第一阶段交付：独立 `/agent`、可恢复会话、真实文本模型、提示词/剧本/分镜草稿、少量明确的业务工具。画布改写、媒体生成、自动执行和 Skill 导入后续接入。独立 Agent 的对话与产物不要求存在 canvas ID。

## 2. 官方证据与适配判断

### 2.1 版本依据

原 `badlogic/pi-mono` 已重定向到 [earendil-works/pi](https://github.com/earendil-works/pi)。本次以已发布 [v1.4.0](https://github.com/earendil-works/pi/releases/tag/v1.4.0) 为源码基线，tag 指向 `4a080252f06caf63a525d7873c5d94d3c23887e0`，发布于 2026-10-21 UTC。当前包名为 `@earendil-works/pi-agent-core`、`@earendil-works/pi-ai`；不照抄旧 `@mariozechner/*` 教程。

这两个包在该 tag 下都是 1.4.0、ESM、MIT、要求 Node >=22.19.0。项目 Node 24 部署方向满足运行版本要求；仓库当前写的最低 Node 22.12 在实际接入时需要同步调整。尚未安装和构建，版本兼容性只完成静态核对。依据：[agent package](https://github.com/earendil-works/pi/blob/v1.4.0/packages/agent/package.json)、[ai package](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/package.json)、[许可证](https://github.com/earendil-works/pi/blob/v1.4.0/LICENSE)。

使用 find-docs / Context7 定位资料，再核对官方 tag 的 README、类型和源码。来源哈希与检查范围见 证据清单。没有把第三方完整源码放进业务仓库。

### 2.2 分层选择

| Pi 层 | 核实的能力 | OpenGenCanvas 的选择 |
| --- | --- | --- |
| `pi-ai` | 模型/供应商适配、流式消息、工具调用数据、usage、上下文转换；支持自定义 provider | 使用；只注册已适配协议，不把 Pi 内置模型清单自动发布到前台 |
| `pi-agent-core` | Agent 内存状态、工具执行、事件、abort、上下文和请求钩子 | 使用；每个运行构造实例，持久记录从 Go 加载 |
| `pi-coding-agent` SDK/CLI | 默认文件会话、资源发现、配置和编码工具；JSONL 树与分支 | 首期不用；定制它会引入多余的文件/工作目录语义 |
| `pi-durable` | 持久会话、工具任务、恢复、自己的调度与存储合同 | 暂不使用；官方标为 Experimental，且会与现有 Go/River 责任重叠 |

依据：[pi-ai 文档](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/README.md)、[Agent 文档](https://github.com/earendil-works/pi/blob/v1.4.0/packages/agent/README.md)、[SDK 默认行为](https://github.com/earendil-works/pi/blob/v1.4.0/packages/coding-agent/docs/sdk.md)、[会话文件格式](https://github.com/earendil-works/pi/blob/v1.4.0/packages/coding-agent/docs/session-format.md)。

不能笼统说 Pi 没有持久化：`pi-durable` 已提供 Memory、IndexedDB、SQLite、JSONL、Cloudflare 存储及自定义后端合同。但文档要求一个 storage 同时由一个进程拥有，没有跨进程锁；未列出现成 PostgreSQL 适配。接入自定义后端仍要处理 Go 权限、River 同事务和外部副作用，当前不值得让两套系统同时调度业务。其 replay-safe 工具同样需要外部幂等，不能提供供应商计费 POST 的 exactly-once 保证。依据：[durable 文档及 Storage/Tools 章节](https://github.com/earendil-works/pi/blob/v1.4.0/packages/durable/README.md)。

### 2.3 必须适配的细节

- v1.4.0 的 `Agent.subscribe` 会等待异步监听器，最终助手消息处理发生在工具预检之前；可用于先提交消息、再执行工具。低级 `agentLoop` 流是观察通道，不能直接当持久化屏障。依据：[agent.ts](https://github.com/earendil-works/pi/blob/v1.4.0/packages/agent/src/agent.ts)。
- `prepareRequest` 可装入当前权威上下文；`finishTurn` 可结束继续推理；`beforeToolCall` 可拒绝。工具 `terminate` 只有本批全部结果都要求结束时才提前停，不能拿一个 `terminate: true` 当完整审批状态机。依据：[types.ts](https://github.com/earendil-works/pi/blob/v1.4.0/packages/agent/src/types.ts)。
- 默认工具执行为并行，首期显式设为串行。接入版本变化时重新验证事件顺序，而非依赖教程印象。
- Pi 的 HTTP `fetch` 注入不覆盖 WebSocket，且不是所有适配器都支持。首期只走已核实的 HTTP 流式协议，禁用自动切到 WebSocket。依据：[pi-ai 请求类型](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/src/types.ts)。
- 所核对 OpenAI-compatible 路径把底层 SDK retry 设为 0，并调用 Pi 的重试 helper；该 helper 默认也是 0。我们仍在受控 `streamFn` 显式设置 0，并验证实际路径，不能只检查 SDK 或依靠全局默认。依据：[openai-completions.ts](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/src/api/openai-completions.ts)、[provider-retry.ts](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/src/utils/provider-retry.ts)。

## 3. 服务职责与部署

```mermaid
flowchart LR
  UI[Start 独立 Agent 页面] -->|会话、发送、停止、事件| Go[Go Agent 业务 API]
  Go --> PG[(PostgreSQL)]
  Go -->|同事务入队| River[River Agent Worker]
  River -->|运行 ID、代次、限域授权| Pi[Node：Pi 执行器]
  Pi -->|消息检查点、工具调用| Go
  Pi -->|协议请求，经受控 fetch| GW[Go 模型出站模块]
  GW --> Upstream[推理供应商]
  Go -->|后续显式确认| Media[既有图片任务与素材服务]
```

| 层 | 负责 | 不承担 |
| --- | --- | --- |
| Start/React | 登录入口、会话 UI、流式订阅、输入草稿、用户确认 | 不在浏览器运行 Pi，不保管供应商密钥 |
| Go Agent 模块 | owner、状态转换、事务、运行快照、限流、确认、事件、工具业务规则 | 不再手写一套模型对话循环 |
| Go 模型出站模块 | 选择冻结连接、校验请求、注入认证、公网 DNS/IP 检查、发送与中止、step 记录 | 不是任意 URL/任意请求头代理 |
| Pi 执行器 | 已批准模型的协议编码/解析、流式消息、工具循环、上下文适配 | 无数据库访问权、供应商原始密钥、任意 shell 或文件工具 |
| PostgreSQL/River | 权威会话、消息、执行记录及持久调度 | 不新增 Redis、SQLite 或 JSONL 业务存储 |

建议部署增加可选 `agent-runtime` Node 服务，复用 Node 24 镜像基线，只有内部网络接口、不暴露公网端口、不挂载源码或用户目录。未启用该服务时画布照常使用，Agent 显示不可用原因。

Go Worker 调用固定运行服务地址；运行服务回调 Go 使用短期的 run ID + generation + scope 授权。服务间部署凭据用于建立信任，逐次调用还必须核对具体运行、代次、账户状态和权限。不能用一个内部全权 token 接受任意 user ID。

内部服务通信是独立的固定可信通道；供应商自定义 URL 仍沿用公网限制，不能为了 Node ↔ Go 内网通信放宽现有 `outbound` 校验。

## 4. 会话设计

### 4.1 四个概念分开

- **会话 Session**：长期容器，属于用户；标题、默认模型/模板、归档状态。可跨很多次发送。
- **消息 Message**：用户输入、助手输出、工具结果等不可随意覆写的记录；区分流式部分和最终完成。
- **运行 Run**：一次用户发送所启动的处理，可以包含多个模型请求和工具调用。点击重试新建运行并关联原运行，不改写旧记录。
- **步骤 Step**：一个具体模型请求或工具调用，是防止恢复时重复执行的边界。不能只用一个 run ID 覆盖整轮所有计费请求。

首期一条会话只接受一个活动运行，多标签可阅读；发送带预期对话 revision，旧标签或已有活动运行返回 409，保留输入，不自动排队或重发。Pi 的 steering/follow-up 队列暂不开放为产品功能。

页面 GET `/agent` 不建会话、不请求模型。首次发送由一个事务创建会话、保存消息、建立运行及 River 作业。刷新依赖服务端记录；未发送文本可做按用户/页面隔离的浏览器草稿，不能混成已发送记录。

会话标题取首条用户文本的确定性摘要，允许改名；不为标题另发计费推理。首期支持归档，不实现分支树、编辑已发送消息或永久删除；重写内容以新消息继续，旧结果仍可追溯。

### 4.2 建议记录与约束

下面是迁移设计草案，不是已经创建的表。记录量按真实行为增长，不预建没有消费者的模块。

| 记录 | 核心字段/职责 | 必须约束 |
| --- | --- | --- |
| `agent_sessions` | owner、title、默认模型/模板引用、对话 revision、metadata version、archived_at | owner 授权；改名不无故使发送 revision 冲突 |
| `agent_messages` | session、run、seq、role、规范化内容块、partial/complete/interrupted 状态、私有 provider 元数据 | session+seq 唯一；保留 toolCall ID 配对；浏览器不读取私有字段 |
| `agent_runs` | session、requestId、inputHash、状态、冻结模型/模板/工具/策略、usage、lease generation、checkpoint、stop_requested_at | owner+requestId 唯一；同 ID 不同输入拒绝；同会话至多一个活动运行 |
| `agent_steps` | run、step index、kind、requestHash、toolCall ID、派发/完成状态、错误、usage、结果引用 | run+step index 唯一；提交未知不自动重发 |
| `agent_events` | session 单调 seq、run、event type、安全 payload、运行来源事件 ID | 事务提交后推送；来源事件幂等，客户端按 seq 去重 |
| `agent_artifacts`（首个产物工具时加入） | session/run、kind、artifact ID+revision、结构化正文、来源消息 | 草稿版本追加；失败不返回伪造 ID；归档不破坏引用 |
| `agent_actions`（接画布/计费工具时加入） | 提案、目标、输入摘要、版本、确认/拒绝、执行状态、下游任务/回执 | 确认绑定精确输入与版本，重复确认返回原结果 |

完成消息是会话内容的权威记录；事件表用于有限期重放，不能作为另一份可编辑聊天历史。流式更新的消息内容与对应事件一起提交。事件过期后客户端重新加载会话快照，不从头重发用户请求。保留时长在实际容量估算后确定，未到期不得提前清掉活动运行所需事件。

Pi 原生消息不直接成为公开 API。应用采用版本化内容块（text、tool_call、tool_result、artifact_ref、asset_ref 等）；确有恢复需要的供应商签名/opaque blocks 放服务端私有、版本化字段，必要时加密，不能只保存展示文本而丢掉工具配对。首期 UI 展示答案与简短执行状态，不输出原始内部推理或未经清洗的供应商错误。

### 4.3 运行、停止与恢复

建议运行状态：`queued → running → succeeded / failed / cancelled / interrupted / uncertain`。`stop_requested_at` 是停止请求，不能一点击就伪装已停止。`uncertain` 表示存在上游已接受但结果未知的步骤；保留可能发生费用的信息。

1. 接受发送时事务锁会话，校验 owner、revision、幂等和限额；保存用户消息、运行、初始事件，并用现有 `DB.Transaction` + River `InsertTx` 入队。River Args 只含 run ID，不放消息正文和凭据。
2. Worker 取得执行租约，读取快照，再调用 Node。Node 从 Go 检查点还原 Pi 实例；一个实例只属于一个 run attempt，不跨用户共享可变 messages 或模型配置。
3. 每次模型 dispatch 前先建 step 并标记派发边界；每次工具执行前先持久化完整 tool call。不能执行流式 JSON 尚未完成的参数。
4. Node 将正文按小批次回传（建议约 100–250ms 或达到字节阈值），Go 提交后才对浏览器发布。最终消息、工具意图和结果必须等待持久化 ACK 后才能继续下一步。
5. 异步订阅屏障失败时中止运行，Go 拒绝后续 step/tool；不因 Pi 生成了错误事件就写一条成功终态。`agent_end` 不是业务成功条件，还要检查 stop reason、运行状态和全部检查点提交。
6. 浏览器刷新只重连事件；离开页面不等于取消已接受任务。显式停止由 Go 落库、禁止新 step/tool，并传播 AbortSignal 到 Node 和上游连接。
7. Node/Worker 崩溃后，只有明确没有派发的步骤或已经提交完成的检查点可以安全继续。已经派发、结果不完整的模型 POST 标为 interrupted/uncertain，不自动重新调用。已经完成的工具返回原结果，不再次写入。
8. River rescue/retry 先检查 run/step 状态和租约，不重跑整轮。旧执行器迟到事件因 generation 过期被拒绝；新执行器不能重派原 sending 步骤。
9. 若用户要求继续，创建关联的新运行并明确这是新的模型请求；终止工具批次要保留合法 transcript，给未执行调用配明确的取消/中断结果，不留悬空 tool call 或伪造成功。

租约只能防止新的不合法派发，不能撤回已经发给供应商的请求。数据库与供应商之间不存在分布式事务，本方案不承诺推理请求 exactly-once。

### 4.4 上下文

每轮记录实际使用的消息范围、模板修订、引用内容和模型修订。用户前台能看到用了哪些附件/产物；独立入口默认没有画布上下文。附件与画布接入后，引用仍须按账户授权，不接受用户传入的任意 URL 作为服务端抓取目标。

首期完整保留服务端历史，按目标模型窗口装入有界上下文。优先保留系统规则、当前需求、已选择产物和最近的完整消息/工具批次，不从批次中间裁断。超限时解释原因并允许缩小引用或新建会话，不悄悄丢弃旧约束。

自动摘要后置；接入时摘要本身需运行记录、模型成本、覆盖消息范围与来源版本，保留原消息。模型切换在下一轮生效；若历史包含新模型无法接收的多模态/私有块，则显式转换为有来源的摘要或要求新会话，不假定跨供应商完全无损。

## 5. 模型接入设计

### 5.1 沿用后台分层，新增 chat 能力合同

现有连接存储已包含密钥/请求头加密、版本、超时、并发；模型发布是连接+模板一对一绑定。继续复用这套管理方式，新增 `kind: chat` 及对应聊天执行解析，不把所有模型塞进图片执行入口。

当前 `models.ResolveExecution` 明确只接受 APIMart 图片模板，连接 provider 也只有 apimart/volcengine 枚举；因此不能只在前台加一个聊天模型下拉框。正式接入需要同步模板、Go 校验、后台配置、公开合同、OpenAPI/TS、迁移及文档。已有图片/视频返回行为保持兼容。

| 信息 | 权威来源/存储 | 前台可见 | 消费方式 |
| --- | --- | --- | --- |
| connection：厂商、地址、密钥、请求头、超时/并发 | 既有后台加密连接，版本化保存 | 用户只见可用状态，不见连接策略与凭据 | Go 解密运行快照，出站时注入 |
| access：协议、upstream ID、兼容选项 | 内置协议模板+后台填写上游 ID+已校验兼容预设 | 不暴露任意协议编辑 | Pi provider 编解码；Go 决定实际地址/模型 |
| chat capability：text/image input、tools、streaming、context/output limit、reasoning levels | 原厂/接入官方文档与真实验证，记录来源与模板修订 | 只返回当前能使用的能力 | 输入校验、模型选择、上下文与工具发布 |
| display：名称、启停、顺序、默认 | 既有模型发布配置 | 可见 | 会话选择；停用影响新运行 |
| policy：轮数、工具数、输出、时间与并发上限 | 服务端版本化策略 | 必要的限制与原因 | Go 每个步骤再准入，run 冻结策略 |

“chat + tools”不能因为某地址兼容 Chat Completions 就自动为 true。用户已确定 OpenAI 兼容方向；本稿将首期收敛为 HTTP Chat Completions，具体地址、密钥、上游 ID 由管理员配置，不硬编码服务商或 Pi 内置型号。先验证一个文本模型的流式/工具闭环，不宣称现有 APIMart 或火山凭据已经可用于聊天。自定义接入需要放宽当前连接+模板一次绑定的限制，同时保留媒体模板原有约束，详见配置方案。

Pi 内置模型表是适配参考，不是本产品目录权威。普通用户只看到管理员启用且符合本阶段能力要求的模型。供应商、协议、模型名称、前台显示名分别管理，避免把中转平台名称当模型能力。

### 5.2 推理请求通过 Go 出站

建议用 **Pi 的协议实现 + 受控 fetch → Go 固定出站端点**：

1. Go 为运行冻结接入、模型/模板、有效参数、加密凭据策略。Node 只得到非敏感模型描述、上下文与 run 限域令牌。
2. Node 使用自定义 provider，不加载机器上的个人 OAuth、环境 API key、`auth.json` 或动态发现出的模型。首期适配可用显式的非敏感占位认证满足 SDK 构造要求，但绝不能发给供应商。
3. Pi 负责生成该协议请求体和解析响应。注入 fetch 将每次调用绑定到 run/step；只有预期 POST 路径/模型允许通过，不采信传入 URL、认证头或任意请求头。未覆盖的传输立即失败，不回退到全局 fetch。
4. Go 验证 run/step/代次、账户状态、协议、model、输出上限、声明工具白名单、body 大小和快照一致性；最终 URL、认证及自定义头由 Go 构造。用户或 Node 不能借这个端点请求任意地址。
5. Go 使用现有 `outbound` 的 DNS/连接 IP、TLS、无代理、无自动跳转规则发出请求，过滤响应头并转发有限大小的流。Pi 解析为规范消息；内部调用令牌永不转发上游。
6. Go 记录派发及 HTTP 状态、供应商 request ID；Pi 回传解析后的 usage 和最终消息。仅 HTTP 200 不等于生成成功，流中断或最终提交失败不得标成 succeeded。

这个受控 transport 是实际需要增加的集成工作，目前未实现。它让现有出站与密钥规则只有一个执行点；代价是多一跳内部流式转发，需要验证取消传播、背压、超时、断流和代理缓冲。首期不实现通用模型网关产品，也不一次支持 Pi 的所有 provider。

如果未来某协议无法通过可注入 HTTP transport 使用，则单独评估出站适配，不能为便利把全部密钥交给 Node 或放宽公网规则。Go→供应商的授权头与 Node→Go 的内部授权头是两套完全不同的凭据。

### 5.3 默认值、测试与用量

建议运行初值（实施前按首模型能力复核）：最多 8 个模型步骤、16 个工具调用、每次输出不超过 `min(4096, 模型上限)`、总执行 180 秒、同会话 1 个活动运行。参数由服务器约束，普通用户不需要填写。上下文窗口、reasoning 等无权威依据时不猜测合法范围。

这些值作为版本化平台 Agent 策略保存，提供服务端默认；管理员保存成功影响新 run，已接受 run 使用快照。第一阶段只开放真正消费的设置；通过缩小上限的集成测试证明限额会阻止下一步请求。用户输入模型参数也必须通过同一校验，不能绕过输出上限。

连接保存、无计费鉴权检查、显式文本试运行、显式工具试运行分开记录。若供应商没有可靠无计费检测接口，显示「未验证」，不自动发一句聊天来冒充连接测试。

usage 以实际返回为主，缺失为 unknown，不记成 0。价格估算仅在有可追溯价格及修订时展示；Pi catalog 的成本不是账户真实账单。首期以请求数、token 和并发控制成本，不引入积分或支付系统。用户点击发送授权本轮有界推理，不授权媒体自动生成。

## 6. 工具调用设计

### 6.1 工具、模板和模型分开

- 模型决定如何推理并提出调用。
- 创作模板/Skill 定义提示与输出要求，引用允许的工具子集；文档内容本身不能扩权。
- 工具是 Go 认可的具体业务能力，有输入 schema、输出 schema、版本、作用域、副作用等级、限额和幂等规则。

工具定义保留一份版本化合同，生成前端/Node 类型和 Pi 参数 schema，Go 仍作 schema 与业务校验。不在 UI、Pi、Go 各手写一套不同字段。首期无需开放第三方 MCP、shell、任意文件读写、任意网络请求和用户上传代码。

### 6.2 第一批工具

| 工具建议名 | 参数 | 权限与副作用 | 首期价值 |
| --- | --- | --- | --- |
| `list_available_models` | kind；有限过滤 | 当前用户可见目录，只读，不返回连接凭据 | 回答用户能使用哪些能力，不凭模型记忆编造 |
| `get_session_artifact` | artifactId、revision | 仅本会话且同 owner，限长只读 | 对指定剧本/分镜草稿继续修改 |
| `save_creative_draft` | kind、title、结构化内容、可选 baseArtifactRevision | 只追加本会话草稿版本；不覆盖画布，不触发生成 | 对话产出可引用的文本/分镜草稿 |

第一版普通文本回复直接保存为消息，不要求每条回复都调用产物工具。只有需要独立版本、引用和继续编辑的剧本/分镜才建立 artifact。

分镜草稿 schema 建议含镜号、画面、动作、镜头、台词/旁白、可选时长；这些是创作计划字段，不声明媒体模型已支持对应参数。

后续工具可加入 `read_canvas_selection`、`propose_canvas_changes`、`propose_image_generation`、`get_generation_task`。前两类尊重选择与 revision，后两类复用现有图片任务；首期不提供无画布生成接口或隐藏节点。

### 6.3 一次正常工具调用

```text
Pi 获得完整 assistant tool call
  → message_end 提交并收到 ACK
  → Pi 参数 schema 校验 + beforeToolCall 预检
  → Go 验证 run/代次/owner/工具版本/参数/次数
  → 写入 step 意图（稳定 toolCall ID + 输入摘要）
  → 执行 Go 业务动作，写入结果与事件
  → 返回持久化结果，Pi 加入 toolResult
  → 提交工具结果检查点后，才允许下一模型请求
```

`beforeToolCall` 是提前拒绝与提示，Go 是最终权限边界。toolCall ID 在 run 内唯一且关联已保存的 assistant 消息，重复调用同输入返回原结果；换参数拒绝。新 attempt 必须沿用原调用 ID，不能重新生成绕过幂等。

本地草稿写入与 step 完成在同一 PostgreSQL 事务。后续图片创建要把 action/step 绑定、图片任务和 River 作业纳入同一业务事务；HTTP 调用成功后再独立记 step 不足以保证原子性。读工具可有限重试；写工具只按相同幂等键查询/恢复，不重新执行未知外部副作用。

### 6.4 用户确认采用持久提案

建议首期不把 Pi 进程挂起等待用户，也不让 `beforeToolCall` 返回 block 来模拟持久暂停。

当后续工具涉及画布写入或计费时：

1. 模型只调用 `propose_*`，Go 持久化提案，返回 proposal ID 和明确的「待用户确认」。这个工具调用正常完成，提案本身没有生成副作用。
2. Pi 可以解释提案并结束本轮；run 的成功只表示本轮回复完成，不表示提案已执行。UI 分开显示运行状态和 action 状态。
3. 用户审阅、修改、确认/拒绝发生在 Go action API。修改会生成新提案版本/输入摘要，使旧确认失效。确认请求携带稳定 requestId 与预期 action version。
4. Go 重新校验当前 owner、模型可用性、目标 revision、画布编辑资格及参数；确认与实际任务接受在同一事务发生。被停用的模型不能因旧提案绕过校验。
5. 重复确认恢复同一结果。画布接管或参数变化产生冲突，保留提案重新核对，不自动确认新输入。用户正在编辑的画布由编辑器应用，Agent 不抢租约。
6. 执行结果以持久 action/task 事件显示，不为一句完成提示自动再开一轮推理；用户继续追问时开启新 run，并可引用已确认结果。

因此第一阶段不需要 `waiting_confirmation` 活动运行状态。此前调研稿列出的该状态是候选；本设计将等待放入独立 action，以免占用 Worker 或阻塞会话。只有未来确有跨步骤人机流程需求时，再设计持久续跑及其 transcript 配对。

所有待确认 action 绑定产生它的会话 revision；用户新发需求时旧 action 标记需重新核对，不让过期计划仍可一键执行。拒绝/过期是 action 的状态，不改写原工具结果为别的历史事实。

## 7. API 与事件草案

下面路径是讨论名，后续统一进 OpenAPI；不在本轮新增空 handler。

| 接口 | 语义 |
| --- | --- |
| `GET /api/v1/agent/sessions` | 当前用户会话分页与归档筛选 |
| `GET /api/v1/agent/sessions/{id}` | 会话、消息分页、活动运行及事件游标的可恢复快照 |
| `POST /api/v1/agent/runs` | sessionId 可空；requestId、expectedRevision、内容、引用、模型/模板选择；接受时同事务写入并入队 |
| `GET /api/v1/agent/requests/{requestId}` | 按当前账户找回接受结果，解决首次创建会话时响应丢失 |
| `GET /api/v1/agent/runs/{id}` | 权威运行、步骤摘要和错误 |
| `POST /api/v1/agent/runs/{id}/stop` | 幂等停止请求，返回已确认状态 |
| `PATCH /api/v1/agent/sessions/{id}` | 标题/归档/默认选择，metadata version 检查 |
| `GET /api/v1/agent/sessions/{id}/events?after={seq}` | 同源 Cookie 鉴权的 SSE；支持 Last-Event-ID，URL 不含 token |
| `GET /api/v1/agent/artifacts/{id}` | 经过归属校验读取草稿及版本 |
| 后续 `POST /api/v1/agent/actions/{id}/decision` | 确认/拒绝，version、requestId；返回原 action/task 回执 |

事件使用 OpenGenCanvas 自有类型：`run.accepted`、`message.delta`、`message.completed`、`tool.started`、`tool.completed`、`artifact.created`、`run.completed`、`run.failed`、`run.interrupted` 等；不透传 Pi 原始事件结构和私有块。事件 seq 用于排序/去重，不承担资源授权。

发送返回 202 + run/session ID；SSE 连接失败只能重连 GET，不重发 POST。当前 `services/api/auth.ts` 的 `accountRequest` 会丢弃所有 202 响应体，实际接入需处理这个合同差异，不能照搬后拿到 undefined。

SSE 应使用独立流式请求封装，普通 JSON 请求继续现有 service；同源反代检查流式刷新、缓冲和超时。连接时校验账户与归属，长连接也处理账户禁用/会话失效；未授权后关闭，不继续广播私人消息。Node 内部 dispatch、checkpoint、tool 和模型出站端点与这些浏览器 API 隔离。

错误分类至少包括：未登录/禁用、无权访问、会话版本冲突、已有活动运行、模型不可用、参数非法、上下文超限、账户/接入限流、上游鉴权/余额、断流、提交未知、租约失效。不要把全部错误变为「重试」并自动重新计费。

## 8. 与当前仓库的接点

| 当前实现 | 未来必要变化 |
| --- | --- |
| `routes/index.tsx`、`pages/workbench/workbench-page.tsx` | 协调平台导航，增加独立路由；不改画布主体 |
| `models/service.go`、`connection_settings.go`、`execution.go` | 扩 chat 模板/能力、执行快照与解析；保留图片专属校验 |
| `outbound/client.go` | 复用安全出站，增加受控聊天流传输与停止；不放开代理/跳转 |
| `database/database.go` | Goose 新迁移、按功能启用的就绪检查；沿用 GORM/sql.Tx 事务桥 |
| `jobs/diagnostic.go` | 显式注册 Agent queue，避免当前“有任意 register 就开 images”规则被误用；分配独立并发 |
| `httpapi`、`packages/contracts/openapi.yaml` | 会话/运行/事件/工具合同、权限、CSRF、生成 TS |
| `services/api/auth.ts` | 正确消费接受请求的 202 JSON，流式请求独立封装 |
| Compose/Caddy、启动文档 | 可选 Node 执行服务、内部认证与就绪状态、SSE 代理验证 |

建议新增职责位置：`pages/agent` 与其专用控件、`services/api/agent.ts`、会话 query/stream hooks、`lib/agent` 纯规则、`apps/server/internal/agent`、`apps/agent-runtime`。只有真实实现时才建文件；不加通用 features、空 barrel 或第二套格式检查工具。

Node 内部保留一个薄 Pi adapter：将业务消息/模型/工具转成 Pi 输入，将事件转为业务检查点。不要将 Pi 类型暴露为公共 API，也不设计支持十种 Agent 框架的抽象层。这样未来更换内核不需迁移全部业务表和前端组件。

## 9. 分阶段工作与验收

1. **设计定稿**：按已确认的独立入口、OpenAI 兼容及后台配置方向收敛字段与运行合同；首个真实上游在后续验证阶段通过后台录入，不是继续设计的前置条件。
2. **最小接入验证（后续获实施指令才做）**：固定 Pi 版本，用模拟 HTTP 上游检查受控 fetch、完整 tool-call 流、异步持久屏障、取消、retry=0、非法工具和断流。通过后再锁依赖，不直接在正式页面试错。
3. **独立文本会话闭环**：迁移、Go 会话/运行、River、Node、SSE、正式 `/agent`、真实模型配置与文本验证；支持刷新、停止和错误恢复。
4. **草稿工具闭环**：产物版本、工具记录、同账户/同会话授权、幂等和模板，验证真实分镜/剧本产物读取与继续编辑。
5. **后续画布与媒体**：提案确认、编辑器应用/保存回执、现有图片任务和结果；与画布团队按合同接入，不同步改节点渲染体系。

最小充分验证矩阵：

| 层面 | 必须验证 |
| --- | --- |
| Pi adapter/模拟上游 | 流式文字/工具 JSON、多个工具顺序、工具出错、事件 ACK 失败、模型次数上限、取消传播、无隐式重试、无法绕过 fetch |
| 真实 PostgreSQL/River | 发送与作业原子提交、首次请求幂等恢复、跨账户隔离、并发标签 409、旧代次拒绝、Worker rescue 不重发派发中步骤 |
| 故障恢复 | 模型请求前崩溃、POST 后崩溃、流中断、工具事务完成但响应丢失、最终消息提交失败；分别给出正确状态而非一概重试 |
| 正式浏览器 | 创建、发送、停止、刷新恢复、历史分页、归档、窄屏、键盘、202 响应、SSE 断线；不以演示组件替代 |
| 配置与出站 | 版本冲突、模型停用、生效时点、密钥/头不泄漏、私网/DNS/重定向拦截、内部 token 不外发、无模型时明确禁发 |
| 真实供应商 | 有效凭据下文本、tool call、usage 与停止；显式执行，独立记录费用与结果。连接测试成功不能代替 |

目前结论是“静态评估适合，建议有限采用”，不是已经验证生产可用。Pi 的版本/API、首模型的工具调用和受控 transport 仍需上述最小验证；若关键协议无法受控接入，先重新评估 adapter，不扩大权限作为兜底。

## 10. 还需要落定的事项

协议方向与配置来源已经确定：**OpenAI 兼容，地址、密钥和上游模型 ID 均来自后台**。首期以 Chat Completions 为具体合同；设计无需等待用户提供凭据。后续真实验证需要管理员配置一个支持流式工具调用的型号及其能力依据，不要求把这个型号加入代码里的固定清单。

本稿建议已给出默认取舍：Pi core+ai、Go 权威会话、独立 Node 执行、受控模型出站、会话串行、内置模板、草稿工具、持久提案、首期不自动媒体生成。具体表名、运行限额和 UI 控件仍可在实施前微调，不要求用户逐项批准。

本轮只新增设计文档与来源哈希，并在前期调研稿标记已确认方向；未执行安装、编译、测试、数据库迁移或真实模型请求。
