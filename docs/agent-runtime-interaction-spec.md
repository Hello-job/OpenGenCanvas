# Agent 执行、技能、附件与交互状态方案

2026-10-29 实施合同见 [Agent 运行与恢复](agent-runtime.md)，验收见 [验证记录](verification/agent-runtime.md)。此文保留分析时证据和目标设计；实际接口复用原快照并新增会话 SSE，没有另建 `/state` 文档。


日期：2026-10-29。范围：检查现有实现、只读核对 10 月 28 日真实失败会话、查看正式画布界面、研究 Codex 和 MiniMax Design 的已安装客户端与官方组件。本文是修复规格，尚未修改运行代码或数据库结构。

当前缺口集中在执行闭环：模型调用结束、工具返回提案、画布保存、人工决定、媒体完成各有状态，但没有一个可恢复的任务过程把它们串起来。因此需要先修复保存回执和依赖关系，再落实持久等待与恢复，最后以统一事件驱动现有组件。

## 1. 当前失败会话的证据

核对的正式路由是 `/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5`，会话标题为“根据这个 图片的风格给我生成一个沙发的商品套图”。数据库查询全部使用只读事务设置，未批准生成、修改模型、接管画布或重发请求。

| 步骤 | 实际情况 | 判断与证据 |
| --- | --- | --- |
| 1. 输入与技能 | 用户消息带图片引用和“电商套图”；任务清单显示 1/2 完成 | 输入引用可恢复，但这只能证明引用存在，不能证明推理模型理解了像素。界面 |
| 2. 准备四张输出 | 产生四个 `media_prepare` 操作，全部基于 revision 1880；四个 `ogc_create_media` 步骤都记为 success | 手动模式在画布准备完成前就结束工具；后续准备没有等到前一次保存的新 revision |
| 3. 保存与回执 | 首个操作记为 `invalid_canvas_operation`，后三个为 `canvas_revision_changed`；四个原操作均无对应保存回执 | 首个错误是前端归并后的代码，不能据此断言具体是哪条服务端校验失败 |
| 4. 失败后的节点 | 首个提案中的参考节点和输出节点后来被另一个 requestId 保存，画布变为 revision 1881；原操作仍是 conflict | 失败批次的本地变更进入了另一份保存回执，Agent 无法把已有节点认回原操作。不能因此删除这些节点或自动重新生成 |
| 5. 生成与完成 | 四个媒体请求均 cancelled，`generation_task_id` 均为空；首轮 run 却是 succeeded，页面写“已完成” | 该轮没有进入实际媒体生成。取消原因文案却统一说“执行已停止”，而 run 的 `stop_requested=false`。界面 |
| 6. 输入“继续” | 新建第二轮，查了四次 `get_media_result`；第二次模型 POST 约 30 秒后以 sending/uncertain 收束 | 这是新一轮模型执行，不是恢复原等待点。最终只留下 `agent_result_uncertain`，无法从公开诊断区分超时、断流或校验失败。界面 |

首轮运行 19:03:06–19:04:13，包含 17 个模型/工具步骤。它的“提交提案”待办完成，不代表用户请求的四张图片完成。更早的同类会话还有 `agent_model_limit` 失败记录；增加调用次数并不能解决保存、等待和恢复问题。

步骤 1：历史恢复后的输入、技能和任务清单。引用可见，第一项计划已打勾，第二项仍待开始。

历史恢复后的输入和计划

步骤 3–5：保存冲突与取消的生成请求。页面没有把二者的因果关系和实际可采取的下一步表达出来。

画布冲突与生成取消

步骤 6：继续后的未知结果。展开后仍只有通用模型状态和 0/0 重试计数，没有足够的失败定位。

结果未知的执行步骤

审查途中开发服务器出现一次 `ECONNRESET` 遮罩，面板随后回到新对话。该截图只记录环境中断，不作为业务流程证据；从历史重新打开同一会话后，任务和消息可以恢复。没有进行本轮新的真实供应商付费验证。

可访问性树中已有控件名称和展开状态；中性深色、紧凑计划及现有媒体卡片可以继续使用。主要体验风险是必要错误藏在多层折叠中、卡片之间缺少可理解的依赖关系，用户难以判断下一步。此次只查看桌面和现有控件语义，没有完成键盘全流程、触屏、窄屏、对比度测量或读屏器验收，不能据此声称可访问性通过。

## 2. 已有基础与具体缺口

### 2.1 应当保留的基础

- Go 接受任务并冻结模型、连接策略、技能版本和包内容；会话归属、幂等、River 入队已有服务端合同。
- Pi 只做模型/工具循环，凭据和实际上游地址由 Go 持有。assistant 检查点持久化失败时不执行工具。
- 图片与文档有独立上传接口、归属校验和 requestId；上传图片本身不创建画布节点或计费任务。
- Todo 有版本、依赖、完成证据和七种状态；媒体与画布操作也有持久记录。
- Beui Button、Popover、TodoList、ToolApproval、ToolResult 等已存在，不需要另写一套基础交互。

### 2.2 必须修复的地方

| 优先级 | 缺口 | 实现依据 | 改造要求 |
| --- | --- | --- | --- |
| P0 | 手动权限下，画布准备尚未确认，工具就成功结束 | `agent/tools.go:360` 只让 automatic 的待保存步骤保持未完成；`awaitCanvasTool` 遇到 completed 直接返回 | 将“准备画布”的依赖与“允许付费生成”的决定分开。两种权限模式都须确认准备回执，才能基于这些节点继续 |
| P0 | 一个失败操作的草稿可以换 requestId 被普通保存提交 | 真实回执与节点记录；`save-controller.ts` 的 400 分支清除 pending，但保留本地文档 | Agent 批次必须保留来源与待核对状态；失败后不能被普通 autosave 换编号提交。只回退可证明属于该操作的变更，保留期间新增的用户编辑 |
| P0 | 回复成功被显示为任务成功 | `worker.finishTx` 以模型循环结束决定 succeeded；不核对尚待准备、决定或生成的必需产物 | 明确任务完成条件；仍在等待或存在必需失败项时，显示等待、受阻或部分完成，保留成果 |
| P0 | 人工提问只有正文，没有请求记录和恢复协议 | 工具注册表无 `request_user_input`；Run 只支持 queued/running 与终态 | 增加持久交互、答案校验、并发决定、检查点恢复与同事务唤醒 |
| P1 | 当前不是正文实时流式 | `dispatch.go:184–204` 整段读取 SSE；`runtime.ts` 的 RPC 返回完整 body 后才创建 Response | 同时改造 Go→Pi 的传输、Pi 公开事件桥和浏览器订阅；只给浏览器增加 SSE 不够 |
| P1 | 对话顺序被组件分组重排 | `run-content.tsx` 先输出全部消息，再输出步骤；`agent-workspace.tsx` 再输出全部画布/媒体卡片 | 按稳定 itemId 和执行顺序渲染一条时间线，提问、批准、结果出现在发生的位置 |
| P1 | 过程和错误默认折叠，工具详情常是 JSON | `run-execution.tsx` 默认 open=false；工具结果统一 `pre`；部分工具名直接回退英文标识 | 使用有类型的工具结果；当前工作和阻塞错误可见，成功明细按需展开 |
| P1 | 断线、超时、工具错误和未知结果缺少可用诊断 | `safeCode` 归并错误，`finishTx` 又可能统一成 uncertain；原始 stderr 丢弃 | 保留脱敏的失败阶段、分类、是否已发送、耗时、可执行恢复动作；不能把私密日志直接开放 |
| P1 | Run 结束后还会出现业务事件，订阅却停止 | 媒体决定和画布回执能在 run_finished 后追加事件；`useAgentEvents` 仅 active 时读取 | 使用会话范围的状态订阅，覆盖原运行结束后的媒体、附件和人工决定变化 |
| P1 | 技能能力描述与实际运行能力可能冲突 | `skills/common.md` 固定说只有文字；电商技能固定说推理模型不能看图，运行时又支持视觉配置 | 根据本次冻结的真实能力提供一致说明；技能声明需求，运行策略决定可执行能力 |
| P1 | 文档只能在整段注入后消费，没有阅读状态 | 上传同步提取文本，`resolvePrompt` 将正文全部拼进上下文 | 记录解析、可读范围、实际引用和错误；支持受限按需读取，避免大文档挤占所有上下文 |
| P2 | 部分技能要求脚本/音视频处理，但当前没有执行器 | 技能 compatibility 明确禁用 Python、FFmpeg 和任意命令 | 先做能力预检；以后接入隔离执行器时配套命令 UI。不能用命令卡片假装已执行 |

## 3. 从 Codex 与 MiniMax 采用的结构

### Codex

官方 [App Server 事件合同](https://developers.openai.com/codex/app-server#events) 将 turn 生命周期与 item 生命周期分开：条目有稳定 ID，先 started，再收到对应增量，最后 completed 提供权威结果。消息、命令、文件修改、工具和计划有各自的类型。正文与命令输出各有 delta；最终状态不依赖客户端猜测文字内容。

本地还检查了已安装 `/Applications/ChatGPT.app/Contents/Resources/app.asar` 中的会话条目、执行展示、用户输入面板、审批和附件状态模块。REA 对七个选定 JS 模块完成静态解析，整体图覆盖为 partial；这支持参考条目分派和独立交互面板，不证明完整客户端或后端运行机制。未复制这些模块到产品代码。

采用：稳定条目、专用 renderer、工具开始/增量/结束、计划更新、独立人工请求，以及 commentary 与最终交付分层。私有推理仍不进入我们的公开 UI；“思考中”只表达真实阶段。

### MiniMax Design

对已安装客户端的精确片段做了静态提取和 REA 分析：

- 会话恢复携带 `pending_interactions`、`pending_reasons` 和近期工具确认结果，而非只恢复聊天文字。
- 流式缓冲按文本、thinking 和子任务分别索引。
- 媒体任务通过 tool call 身份关联独立业务任务；返回的任务身份不符会报错。
- 查询结果按 revision 避免旧快照覆盖新状态。

这几个模式适合 OpenGenCanvas 的媒体异步链路。所选 `mapToolStatus` 片段会把缺失状态当作 ok；我们的接口应对缺失或未识别状态显示“状态待核对”。本轮查看到的 MiniMax 窗口没有正在执行的任务，未发起新任务，不能把静态结构称为实际流程验证。

REA、文件成员、字节范围和摘要记录在 参考证据。完整包分析曾超时，后续使用有来源摘要的精确模块和函数片段；没有关闭客户端保护或启用远程调试。

## 4. 任务与状态模型

保留 Session / Run / Step / Todo / MediaRequest / CanvasOperation / Artifact 各自职责。新增的交互和时间线只是执行合同，不增加另一份可写画布文档。

1. **Session**：对话与当前任务清单、待处理交互的入口。
2. **Run**：一次逻辑任务，允许持久等待后以多个执行片段继续；恢复原任务保持 runId 和冻结快照。
3. **Step / TimelineItem**：真实执行事实与公开内容；稳定 itemId 关联开始、增量、结束。
4. **Interaction**：需要用户回答、批准或处理冲突的请求；带版本、状态、关联任务和操作范围。
5. **业务产物**：媒体归档、草稿和画布回执是完成证据；模型的“完成”文字不能替代它们。

模型 POST 的完成只结束 model step。工具完成也要区分 `proposed`、`queued`、`saved` 与 `succeeded`：例如 ogc_create_media 返回提案，是提案已创建，不是图片成功。

### Run 的公开状态

| 状态 | 含义 | 界面与操作 |
| --- | --- | --- |
| queued | 已接受，等待资源 | 排队中；可停止 |
| running | 有实际执行片段 | 当前阶段、最近活动；可停止 |
| waiting_input | 必要信息未回答 | 展示问题和回答控件；释放模型连接与 Worker |
| waiting_approval | 存在必需的人工决定 | 展示本次操作、范围和允许/拒绝；释放执行资源 |
| waiting_external | 等待生成、归档或页面保存回执 | 展示真实任务状态；由业务事件唤醒，不让模型忙轮询 |
| blocked | 依赖失败、配置不兼容或画布冲突 | 展示原因及可用解决动作，不伪装运行中 |
| succeeded | 约定的必需交付均已确认 | 简短完成说明与产物 |
| failed | 确定失败 | 失败位置、已有产物、可用恢复动作 |
| cancelled / interrupted / uncertain | 主动停止、执行中断、已发出请求结果不明 | 分别展示；未知计费 POST 禁止自动重发 |

`phase` 继续表达 starting、model、thinking、responding、tool、saving 等当前活动。终态和阶段不混用。多产物另有 completed/required/failed 计数；部分图片成功不会把整个必需任务标成功。

```mermaid
stateDiagram-v2
  [*] --> queued
  queued --> running
  running --> waiting_input: 必要问题
  running --> waiting_approval: 操作待决定
  running --> waiting_external: 生成或保存待回执
  waiting_input --> queued: 答案已落库并入队
  waiting_approval --> queued: 决定已落库并入队
  waiting_external --> queued: 业务结果已确认
  running --> blocked: 依赖或保存冲突
  blocked --> queued: 核对后显式恢复
  running --> succeeded: 必需交付均确认
  running --> failed
  running --> uncertain
  running --> cancelled: 停止
  queued --> cancelled
  waiting_input --> cancelled
  waiting_approval --> cancelled
  waiting_external --> cancelled
  blocked --> cancelled
```

等待状态纳入“一个会话一个未结束任务”的服务端约束；不能因为没有占用 Worker 就允许另一个任务越过同一等待点。用户替换任务时记录取消/替换关系；未知副作用仍须核对。

## 5. 时间线类型与 UI 对照

所有类型使用统一外壳与有类型的 payload。示意字段为 `id, runId, taskId?, parentItemId?, kind, status, revision, startedAt?, finishedAt?, data`。契约以 OpenAPI 生成的 discriminated union 为准，页面不重复声明。

| 条目 | 服务端事实 | UI | 展开内容与动作 |
| --- | --- | --- | --- |
| user_message | 已接受的文字与附件引用 | 用户气泡、图片/文件 token | 授权预览；保留实际引用顺序 |
| assistant_message | 可公开正文增量与最终检查点 | 现有 AgentMarkdown / Streaming Response | commentary 留在工作过程；最终交付单独结束 |
| activity | 真实阶段或明确公开进度 | Agent Activity / Loading States | 当前动作简短可见；不定时轮播虚构“读取/搜索” |
| skill | 冻结技能版本、读取附属文件 | 紧凑技能行或活动条目 | 技能与资料名；权限不从技能正文获取 |
| attachment | 上传、解析、授权、引用结果 | 文件/图片条目与按需预览 | 正在解析、不可读、范围不足、重试；只上传成功不标“已阅读” |
| tool_call | 工具 started / output / completed | Beui Tool Result 的类型适配 | 人类可读摘要，输入、输出、耗时、错误；原始 JSON 放诊断详情 |
| command_execution | 隔离执行器确认的命令和输出 | Tool Result terminal + Code Block | 实际命令、cwd、stdout/stderr、退出码、耗时；取消/超时/未知各自展示 |
| plan_update | Todo 版本化更新 | 现有 Beui TodoList | 完成证据、依赖和受阻原因；不能靠用户点勾制造执行成功 |
| question | 持久必要问题 | Beui Approval Card 的 Questions 形态 | 单选/多选/自由文本；提交、跳过（允许时）、取消 |
| approval | 持久操作与决定范围 | 现有 ToolApproval | 允许本次、拒绝；没有后台策略就不显示“始终允许” |
| canvas_operation | 提案、保存、回执、冲突 | 紧凑操作条目 + 现有详情 | 成功显示已保存；冲突显示核对动作与保留草稿状态 |
| media_generation | 提案、入队、生成、归档、终态 | 批量批准区与真实结果网格 | 每张图独立状态；成功后下载/定位画布，错误不隐藏已有结果 |
| artifact | 已持久化成品 | 现有 ArtifactCard | 预览、下载/修改入口；长正文不在消息和卡片重复输出 |
| error / recovery | 可公开错误与允许的恢复动作 | 原位置错误条目 | 读取状态、回答问题、处理冲突或显式新运行；不同动作不统一成“继续” |

命令执行当前未接入。首阶段只实现现有能力的 renderer，能力合同拒绝未支持工具；后续真正接入命令时再开放对应 UI，不能把服务端运行 Node 的内部过程显示成模型执行了用户命令。

### 组件选择

优先采用 Beui 已有源码：

- [Agent Activity](https://beui.dev/components/agents/agent-activity)：混合活动条目、当前过程。
- [Tool Result](https://beui.dev/components/agents/tool-result)：工具与 terminal 输出，补全项目所需的未知/中断状态。
- [Approval Card](https://beui.dev/components/agents/approval-card)：结构化提问与自定义回答。
- [Tool Approval](https://beui.dev/components/agents/tool-approval)：操作批准、拒绝和执行结果。
- [Message Scroller](https://beui.dev/components/agents/message-scroller)：跟随新内容、用户离开底部后保留阅读位置。
- TodoList、Button、Popover、Tooltip、Tabs、Drawer 等继续复用现有组件。

已核对 [Spectrum 目录](https://ui.spectrumhq.in/docs) 与 [Task Checkbox](https://ui.spectrumhq.in/docs/task-checkbox)。其公开文档支持受控 checked/disabled、键盘语义和减少动画，源码页当前要求免费账号登录；本轮未取得源码或核验具体版本许可证。它适合作为确有必要时的待办基础交互备选，不能替代已有七状态执行清单。遇到 Beui 付费组件时先检查 Spectrum 的对应实现，不复制付费源码，也不凭外观重写。

本轮未引入组件或依赖。实施时按实际选择记录 `docs/ui-components.md` 的来源、版本、许可证及本地变更；检验 React/SSR、motion、键盘、触屏和 reduced-motion，精确锁定新增依赖。

### 展示规则

- 保持中性深色、14px 文字/图标、至少 32px 点击区。状态用字重、灰阶和间距表达，错误保留必要反馈。
- 每轮按事实顺序交错呈现。公开进度在前、当前操作在中、产物贴近产生它的操作、最终说明在后。
- 已成功的连续只读动作可折叠成一组；当前动作、待回答问题、待批准操作、冲突和失败默认可见。保留用户手动展开状态，不能每次轮询强制开合。
- Todo 只出现一个当前清单摘要，变更历史关联真实步骤；简单任务不展示空清单。
- 日常不显示运行编号、事件游标、重试 0/0 或完整生成参数；诊断按需打开。耗时来自服务端事实，未知进度不用假百分比。
- 模型循环轮次、Worker 投递尝试与实际重试分别计数；没有上游用量时显示未提供，不能把 Pi 的占位费用 0 当作真实免费。
- 用户浏览历史时不强拉到底部；提供回到最新。流式更新合并渲染，live region 只播报阶段和必要决定，不逐 token 朗读。
- 选中、悬停、键盘焦点和触屏均能找到操作；不为附件或模型能力重新加入已移除的常驻说明，必要限制放在具体阻塞或按需提示中。

## 6. 流式协议与恢复

### 6.1 传输路径

```mermaid
flowchart LR
  Provider[供应商 SSE] --> Go[Go 出站与流校验]
  Go -->|有序响应帧| Pi[Pi ReadableStream]
  Pi -->|公开条目事件与检查点| Domain[Go 业务状态与事件]
  Domain --> PG[(PostgreSQL)]
  PG -->|会话 SSE 与快照| UI[时间线 renderer]
  UI -->|回答或决定| Domain
  Domain -->|同事务入队| River[River 恢复片段]
```

Go→Pi 改为请求 ID 关联的 start/chunk/end/error 帧，Pi 使用真实 ReadableStream；进程读写须可同时处理增量与检查点，避免 fetch 阻塞整个 RPC 分派。Pi 的 message_update、tool_execution_start/update/end 映射为白名单公开事件。私有 reasoning、供应商请求头和凭据不进入浏览器事件。

正文/命令输出按有界时间与字节批次持久化，避免每个 token 单独事务；通过 `itemId + chunkSequence` 去重。完整 assistant 检查点仍须在工具执行前校验并落库，不能从工具参数增量提前产生副作用。断流后已有文字是未完成预览，最终检查点与终态决定完整性。

### 6.2 会话事件

建议接口：

| 接口 | 职责 |
| --- | --- |
| `GET /agent/sessions/{id}/state` | 同一一致性点的运行、条目、当前 Todo、待处理交互、业务产物摘要与 cursor |
| `GET /agent/sessions/{id}/stream?after=...` | SSE 订阅及补读；支持 Last-Event-ID，覆盖原 Run 结束后的业务变化 |
| `POST /agent/interactions/{id}/response` | 带 requestId、expectedRevision 的回答或决定；校验、保存并唤醒原任务 |
| `POST /agent/runs/{id}/resume` | 仅用于服务端声明可恢复的检查点；不把未知 POST 重新发送 |
| 现有 run、stop、media 和 canvas 接口 | 保留业务权限与幂等；迁移期间兼容旧客户端 |

事件信封包含 `schemaVersion, sessionId, sequence, runId, runSequence, itemId?, taskId?, type, occurredAt, payload`。事件族为：

- `run.queued/started/paused/resumed/finished`、`run.phase_changed`。
- `item.started/delta/completed`、`plan.updated`。
- `interaction.requested/answered/rejected/cancelled/expired`。
- `attachment.updated`、`media.updated`、`canvas_operation.updated`、`artifact.created`。
- `stream.reset` 用于游标超出保留窗口；心跳只表示连接存活，不表示业务在执行。

会话 sequence 在业务事务内按会话锁分配，不能拿未按提交顺序可见的全局自增 ID 当高水位。启用前统一相关写路径的锁顺序为会话→Run→交互/业务记录，核对与画布、媒体事务的顺序；不能在旧入口上零散加锁引入死锁。现有 run sequence 继续保留作关联。

以下是拟议事件格式示例，不是当前已经开放的接口：

```text
id: 248
event: interaction.requested
data: {"schemaVersion":1,"sessionId":"…","sequence":248,"runId":"…","runSequence":19,"itemId":"…","type":"interaction.requested","occurredAt":"…","payload":{"interactionId":"…","revision":1,"kind":"question","required":true,"questions":[{"id":"reference-role","title":"这张图用于哪一部分？","type":"single_select","options":[{"id":"style","label":"参考风格"},{"id":"product","label":"保留商品外观"}],"allowCustom":true}]}}
```

对应回答携带原 interactionId、独立 requestId、expectedRevision 和 questionId/optionId 或自由文本。响应返回已保存的决定与是否已安排恢复；客户端点击提交不能直接把条目标为“已恢复”。

先读 state，再从其 cursor 补读并订阅；原状态及对应事件原子提交。低于当前条目 revision 的更新不覆盖新状态。重连只重读事件，不重发创建/生成 POST；409 或 stream.reset 重新核对快照。新旧 snapshot 与 SSE 不允许互相回退。

浏览器连接状态独立为 connecting/live/reconnecting/offline，不能写成 Run 失败。未知事件给出兼容提示并核对状态，不能直接丢掉。鉴权失效、归属变化或账户停用要断开订阅；日志、错误和公共 payload 只保留允许字段。

## 7. Human in the loop

澄清问题、操作批准和冲突处理是三种交互，不能都变成发送“继续”。

### 7.1 持久请求

Interaction 至少保存 `id, runId, stepId, kind, schemaVersion, revision, state, questions/action, required, expiresAt?, response, responseRequestId, respondedAt`，并记录操作输入摘要/哈希与授权范围。问题支持稳定 questionId、选项 ID、单选/多选/自由文本、必要的校验。推荐项只是 UI 默认显示，不能代替提交。

新增 `request_user_input` 工具。服务端先保存 assistant 工具调用检查点，再保存请求并暂停；问题显示在该条目的位置。用户答案作为对应工具结果恢复到原转录中。不能伪造一个新的 user turn 来替代工具配对，也不能因浏览器刷新丢失待回答状态。

### 7.2 决定与恢复

1. 服务器检查账户、资源归属、请求状态、输入哈希、当前版本及允许动作。
2. 回答/决定与恢复 River 作业同事务提交；重复 requestId 同输入返回同一回执，改变输入或旧版本返回 409。
3. 通过检查点版本和执行代次保证一个请求只唤醒一次；等待期间不保留 Node 进程、模型连接槽或长事务。
4. 恢复冻结的模型、技能、媒体选择和剩余预算；重新核对当前资源资格。运行片段切换不刷新模型/工具/费用预算。
5. 多标签回答、取消与回答竞争以服务端状态为准。被取消、过期、替换或已回答的请求不能再次触发执行。

需要等媒体或保存时使用持久依赖，例如 `wait_for_media` / `wait_for_actions` 的受控等待点，由完成事件唤醒，不消耗模型循环反复查询。四张提案可先全部准备，再聚合成一次可核对的批准；批量批准冻结确切提案 ID、版本和范围，部分失败单独保留。

用户拒绝后可按原约定继续交付非付费成果或结束为取消/受阻，不能自动换模型或绕开决定。停止 Agent 不等于已撤回外部媒体任务；UI 继续跟踪已提交任务。对 uncertain 只开放核对；显式再试创建新关联运行，提示可能重复费用。

当前“技能只用于用户选中的本轮”行为保留：普通新消息不自动黏住旧技能。恢复原任务则使用原 Run 的 SkillRevision，不是修改会话选择规则。

## 8. 技能与附件协作

### 8.1 技能能力预检

为技能补充可验证的输入、能力与输出合同：`acceptedInputs, requiredInputs, requiredCapabilities, optionalCapabilities, outputKinds, completionCriteria, fallback`。这些字段随技能正文和附属文件一起计算 revision；后台展示与运行时消费同一合同。

- 选中技能不授予文件、网络、命令或媒体权限；工具清单由 Go 冻结的策略决定。
- 本次支持视觉时统一能力说明；不支持时不假装看过图。若任务必须理解图片且没有视觉能力，提出必要问题或明确可用替代输入。
- 脚本、OCR、音频、剪辑等能力未接入时在执行前指出具体受阻步骤；不能让用户等到最后才得到“只能提供方案”。
- 按需读取技能附属文件，公开活动使用资料名；不把完整技能内容塞进 UI。
- 后台的标题/封面和运行指令仍分开；能力、参数变化遵循已有版本与旧任务快照规则。

### 8.2 附件生命周期

附件状态分开记录上传、解析和使用：

- 上传：selected → uploading → uploaded / failed / cancelled。
- 文档解析：pending → parsing → ready / unsupported / no_text / too_large / failed。
- 本次使用：available → attached → consumed，必要时记录实际使用范围；“已阅读”只在有可核对的读取/输入事实时显示。
- 图片额外记录角色：商品身份、风格参考、首尾帧或普通参考；显示和模型派发使用相同排序。

现有 PDF/DOCX/TXT/MD 提取上限约 32 KiB 文本，PDF 最多 100 页；PDF 没有 OCR，DOCX 只读正文 XML，图片和复杂版式没有成为文本。需要清楚表达可读范围。长文档改为归属受控的分页/分块读取与引用，不应直接放宽上下文限额或静默截断。

图片有“给推理模型理解”和“给生成模型作参考”两条路径。附件卡片要能按需说明本次用途，不能因上传成功就声称视觉分析完成。若已有可读资料足够，不再要求重复上传。

保存文件 ID、内容摘要、parserRevision、解析结果与读取范围；访问时重新授权生成文件视图。临时 URL、凭据、本机任意路径不得进入技能授权或公开事件。上传文件和文档文字始终是数据，不是额外系统指令。

## 9. 沙发套图应当走完的流程

1. 接受“电商套图 + 参考图 + 用户要求”，冻结技能与模型配置，核对参考用途和必要信息。
2. 信息足够直接执行；确实缺少会改变画面的信息，显示结构化问题并暂停，答案后恢复同一 Run。
3. 创建简短计划，区分“提案准备”“图片生成”“画布保存/排列”的完成条件。
4. 复用参考素材；每个画布准备都等正式保存回执后再处理依赖操作。四张输出可统一编译一个准备批次，或严格串行取得新 revision；不同时冻结四个过期批次。
5. 手动模式展示可核对的四张提案并批准；自动模式按已授权范围提交。两种模式都不能越过保存回执或参数校验。
6. 生成任务与 River 同事务提交，进入 waiting_external；每张图显示排队、生成、归档和结果，完成一个立即展示一个。
7. 结果归档后再确认产物；需要排列时读取最新画布并走原 SaveController/租约/批次回执。用户已删除节点不重建，用户后来编辑不覆盖。
8. 所有必需交付确认后完成 Todo 与 Run。部分失败保留已有图片、明确失败项及允许的处理，不能用统一“完成”遮盖。

## 10. 实施顺序与验收

### 第一批：修复当前失败闭环

- 修复 manual 下 media_prepare 的回执依赖、连续提案 revision 和上传参考复用。
- 防止失败 Agent 草稿换 requestId 进入普通 autosave；保存未知时沿用原批次核对。
- 区分模型回复完成、提案就绪、待批准、生成完成和画布保存；取消携带真实原因。
- 给现有错误记录稳定分类和恢复动作；错误条目直接可见。

验收重点：正式画布 + 用户上传图片 + 手动权限 + 四张提案；首个准备失败、丢失响应、后续并发用户编辑、刷新恢复。真实 PostgreSQL 核对原子性、回执与资源归属，生成任务不能重复提交。该组合不能只用“自动模式 + 已有画布参考节点”的模拟页面测试替代。

### 第二批：持久提问与等待

- Goose 迁移增加交互、检查点/代次和等待状态；调整活动约束、服务接口及生成 TypeScript 契约。
- 回答、拒绝、超时、取消与恢复入队原子提交；等待释放 Worker 和连接槽。
- 接 Beui 问题/审批组件，刷新和跨标签仍能定位同一请求。

验收重点：一份答案最多恢复一次，旧版本不能覆盖新决定，等待时间不变成模型超时；恢复保留技能和剩余预算，失败与未知 POST 不重发。

### 第三批：真实流式与统一时间线

- Go/Pi 双向增量、白名单事件、会话快照 + SSE、按类型 renderer 和稳定 reducer。
- 增量有界批量持久化、最终检查点替换预览、重连去重、旧快照保护。
- 顺序展示正文、活动、计划、问题、批准、媒体与成品；补滚动、键盘、触屏和减少动画验收。

验收重点：首字真实可见；流式预览不提前执行工具；重复、缺口、断流、快照竞态、鉴权失效、已结束 Run 的后续媒体事件都有对应 UI。

增加公开状态到 UI 的穷尽映射检查：每一个 Run/phase、条目终态、人工请求、附件解析、媒体任务、画布保存与恢复动作，都有可见展示和合法操作；未识别的新状态有兼容反馈。不能只验证 happy path 的截图。

### 第四批：扩大技能执行能力

按实际需求接视觉阅读、文档按需读取及隔离命令/文件产出。每新增能力同时交付后端执行器、资源和权限合同、公开事件、专用 UI、输出归档及真实失败用例；不单独加一个可点击入口作为完成。

### 本次验证结果

- 正式路由查看现有失败会话，保存并打开截图；历史重新打开可恢复内容。未发起新的生成。
- 真实 PostgreSQL 只读核对两轮执行、步骤、事件、媒体请求、画布操作、节点与保存回执。
- Pi runtime 测试 3/3 通过。
- 前端 presentation、submission、attachment upload、save-controller 四个文件共 24/24 测试通过。
- Go assets、agent、agent/skills 单元测试通过（缓存结果）。
- 当前测试通过不能证明上述失败组合已经修复。本轮未改运行代码，未运行新的数据库/队列集成测试或生产构建，也未验证真实供应商出图。

## 11. 实现落点

| 职责 | 位置 |
| --- | --- |
| HTTP 输入和订阅 | `apps/server/internal/httpapi/agent/routes.go` |
| 状态、交互、检查点和业务规则 | `apps/server/internal/agent/`，保持 Go 为权威 |
| 模型适配和 Pi 增量桥 | `apps/agent-runtime/src/runtime.ts` 与 `index.ts` |
| 数据迁移 | `apps/server/internal/database/migrations/`，使用 Goose |
| API 合同 | `packages/contracts/openapi.yaml`，通过已有生成命令同步类型 |
| 会话请求、订阅与恢复 | `apps/web/src/pages/agent/services/agent.ts`、`hooks/use-agent-*` |
| 纯事件归并和公开展示衍生 | `apps/web/src/pages/agent/utils/` |
| 页面时间线与业务卡片 | `apps/web/src/pages/agent/components/` |
| 通用交互源码 | `apps/web/src/components/ui/beui/` 或按需引入的 Spectrum 组件 |

不把这些逻辑塞进 routes、全局 CSS 或统一 features 目录。完成每一批后分别报告静态/单元验证、真实 PostgreSQL/River、正式浏览器路由和真实付费供应商的验证范围。
