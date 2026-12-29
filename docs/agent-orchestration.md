# Agent 创作编排合同

2026-11-13。参考已确认启用的 MiniMax `resource_v3` 角色/工具边界，基于 OpenGenCanvas 的 Pi、Go、River 与 PostgreSQL 实现；不是替换运行时或复用 MiniMax 二进制。调查证据与推断边界见 研究报告，实施前设计见 [改造清单](agent-minimax-v3-adaptation-plan.md)。

## 入口与执行链路

新建通用创作 Run 时，Go 在加密快照中冻结 `orchestrationVersion=1`。主角色仍叫 `main`，自己理解目标、制定可选 TODO、选择媒体能力、调用工具和组织交付；没有每轮必经的 planner，也没有新增 Plan mode 开关。Pi 继续执行模型—工具—结果循环，Go 负责每次工具授权、业务校验、回执和等待恢复。

```mermaid
sequenceDiagram
  participant U as 用户 / Agent UI
  participant G as Go / PostgreSQL
  participant P as 主 Agent / Pi
  participant C as code 子 Agent / River
  participant S as 离线 Docker
  U->>G: 接受创作任务，冻结模型与预算
  G->>P: 注入主角色策略、授权工具、上下文
  P->>G: delegate_code（目标、工程版本、输入清单）
  G->>G: 同事务保存委派、内部会话、子 Run、River 作业
  G-->>P: 持久等待，释放运行段
  G->>C: 启动子任务
  C->>G: code_project_status → code_checkpoint
  C->>G: code_run（expectedRevision）
  G->>G: 先保存执行中回执
  G->>S: 装载固定版本与授权输入，执行
  S-->>G: 退出状态与产物
  C->>G: code_publish（成功执行的当前版本）
  G-->>P: 恢复原 Run，返回同一子任务终态与成果引用
  opt 用户要求审阅或需要确认方向
    P->>G: review_deliverable（成果 ID + 版本）
    G-->>U: 展示对应成果，等待接受 / 修改 / 停止
    U->>G: 回答 ID、revision、幂等 requestId
    G-->>P: 校验版本后恢复；停止则结束任务树
  end
  P-->>U: 最终结果
```

普通媒体生成、权限审批、归档和画布保存仍走原业务合同。代码发布只产生下载成果，不自动写入画布。成果审阅不是计费授权，TODO 完成也不代表成果成功或用户接受。

旧快照与导演台、Studio、脚本专用入口继续走原合同；新通用 Run 自动启用，不新增未消费的后台开关。策略、模型、工具权限随 Run 冻结，刷新目录或修改后台配置不会改写已接受任务。短剧创作委派仅在选中短剧 Skill 或用户本轮明确提出短剧任务时启用。

## 角色与工具

| 角色 | 工具与职责 | 限制 |
| --- | --- | --- |
| main | 原有媒体、画布、Skill、连接器、可选 TODO / 提问；新增 delegate_code、delegate_short_drama、adopt_short_drama_draft、review_deliverable、list_memories、manage_memory | 自定义程序交给 code；短剧人物与分镜按用户要求委派；execute_skill_script 仅允许所选冻结 Skill 包的入口 |
| art_direction（美术） | submit_image_direction，负责色彩、材质和跨镜头风格 | 仅能提交本轮美术方案 |
| cinematography（摄影） | submit_image_direction，负责机位、构图和布光 | 仅能提交本轮摄影方案 |
| code | code_project_status、code_checkpoint、code_run、code_publish、code_runtime；可选 TODO 与 request_user_input | 无再次委派、媒体生成、连接器、画布修改、长期记忆权限 |
| character_design | submit_short_drama_draft；同一批角色的人物小传、人物关系、外貌和服装设定 | 只读取当前会话明确传入的不可变草稿；只提交一份新成果，不修改来源、共享文件、画布或媒体 |
| storyboard | submit_short_drama_draft；按已保存剧本拆分镜头、对白、动作、时长和参考 ID | 必须传入当前会话已保存的剧本；只提交一份新成果，不修改剧本、共享文件、画布或媒体 |

角色过滤同时应用于模型工具定义和 Go 实际执行入口，不能靠改工具名或注入 Skill 文本越权。子任务只继承冻结模型/策略及所属用户、画布，不继承父会话全文、Skill 包、连接器上下文或长期记忆；输入素材/输出文件逐项校验归属。

短剧任务需要人物设定时，主 Agent 把本轮故事方向、角色数量和已确认设定交给 character_design。需要分镜时，主 Agent 先保存对应剧本，再把剧本及已采用的人物设定交给 storyboard。用户只要求单一阶段时不自动运行其他阶段。造型已确定且两个角色可以各自使用现有材料时，主 Agent 在同一条回复中连续提出两次委派。分镜依赖新角色稿时，先审阅并采用角色稿，再委派分镜。

创作子任务有独立内部会话。来源草稿只以内容副本传入，子 Agent 只能提交一个新草稿；主 Agent 审阅后采用为新 artifact ID，原稿保持不可变。创作子 Agent 没有共享工作目录和文件写入工具，因此不同子 Agent 不会覆盖同一文件。code 项目继续用 expectedRevision 对完整工程版本做并发冲突检查。

### 独立任务并行

每个主 Run 最多 4 次不同委派。所有角色只接受 main 的直接委派。短剧的角色设计与分镜、图像制作组的美术与摄影，可分别组成一对独立任务。每组同时运行的上限为两人，实际并发取决于 Worker 和模型通道容量。

1. Pi 在写入检查点后校验相邻的同名工具调用，向 Go 提供下一条调用的 ID。Go 从已保存的模型消息中读取参数，核对角色、权限、调用顺序与来源。编程、生成媒体、审批、画布写入和其他工具继续按原顺序执行。
2. 两份委派、两个私有会话和两条 River 任务在同一个事务内创建。每个子任务保留独立步骤和回执。重复输入复用已有任务。缺少资料或来源无效时，撤回成对入队的尝试，沿原有单项校验路径处理。
3. 同一根任务的子任务在登记模型或工具步骤时使用事务锁，防止同时占用最后一次额度。对外调用期间不持有该锁。并行任务按活跃成员数分配剩余执行时间，共用本轮预占。父任务等待两项结束后恢复一次，按原调用顺序取回结果。停止父任务时一并停止子任务。
4. 升级时一起构建 Agent runtime 和 Go 服务。旧运行时未提供相邻调用 ID 时保持原执行顺序。无需新增迁移。[并行与交接验收](verification/agent-studio-live.md#并行协作与交接)

### 个人画布的图像制作组

用户点击「开会」时仅展示待命角色。点击「开拍」提交带 `imageCrew: true` 的单轮请求，服务端冻结导演协议 `pi-1.4.0:image-crew-v1`。普通发送和原图追问沿用原有运行方式，手动生成无 Agent 归属。

1. 导演 main 按生图需求调用 `delegate_image_direction`，将整组镜头的文字任务书分别交给美术、摄影。每个角色每轮最多一个子 Run，重复委派复用回执，改写已派发的任务书会被拒绝。成员使用 `pi-1.4.0:image-crew-member-v1`，只接收自己的任务书。子任务会增加模型调用，与导演共用本轮的费用、工具和执行上限。
2. 两位成员分别提交不超过 360 字的不可变方案。委派工具将成功交付的方案复制到导演会话并记录采用关系。导演可以在工具回执中读取两份方案，用户可在对话中展开查看。子会话和原始草稿保持私有。
3. 导演给单张或批量中的每一张图片指定 `crewLead`。服务端校验两位成员的成功状态和已采用成果，把两份方案加入提交审批的提示词，再由导演沿现有权限模式提交。缺少成果、角色无效或合成提示词超长时拒绝提案。角色只能来自本轮，不接受调用方提供的执行 ID。
4. `agent_media_requests.run_id` 指向导演，`crew_run_id` 记录这张图的主导成员。画布以本人画布、节点和当前生成任务匹配。成员仅在自己负责的活动节点间移动。交付方案完成和图片生成完成分别显示，图片按生成队列和保存回执更新。
5. 开拍后，输入框上方按本轮运行和实际委派显示当前发言人。下一步只展示已提交的提案、本轮依赖已满足的计划或已知流程条件。排队、提交和归档时角色在节点上等候，只有生成中才动笔。对话中的「制作记录」按工具步骤汇总已公开的交付方案、画布修改及每张图片的当前回执。只有任务 ID 匹配且画布回执为 `saved` 才计入已保存数。回看使用现有记录，不额外调用模型或存储逐帧动画、内部推理。

启用顺序为 Goose `00163_agent_image_crew.sql`、支持两种新快照的 Worker 和 API、Web。旧请求的归属字段为空。回退前先停止新入口并检查未完成的制作组任务。

## 持久化与边界

Goose `00064_agent_orchestration.sql` 是编排结构的基础迁移；短剧创作草稿字段由 `00074_agent_creative_delegations.sql` 扩展。不使用 AutoMigrate。

| 数据/边界 | 存储与处理 |
| --- | --- |
| 内部子会话 | agent_sessions.internal；普通历史列表过滤，禁止从公开入口追加用户轮次；具体资源仍经过用户及画布权限校验 |
| 父子关系 | agent_runs 的 parent_run_id/root_run_id/agent_id；agent_delegations 固定关联父步骤、子 Run、工程或创作草稿 |
| 原子接受 | 委派、工程、子会话、子 Run、消息、事件、River 作业同事务；工具级拒绝通过保存点回滚中间数据 |
| 重复调用 | 工具 call ID / 输入摘要与持久回执去重；重复回传不重新创建子任务或发布成果 |
| 工程 | agent_code_projects + 不可变 agent_code_versions；完整源码、附属文本文件、参数和 README。expectedRevision 冲突必须重新读取 |
| 创作草稿 | 创作子 Agent 在其私有会话中提交一次结构化成果；adopt_short_drama_draft 在主会话追加不可变 artifact。来源 artifact 只读传入，重复提交不同内容会被拒绝 |
| 执行/发布 | agent_code_executions 先记录再运行；agent_code_publications 只引用当前版本的成功输出，重复发布返回同一记录 |
| 执行未知 | 执行中的 Worker 中断被记录为 uncertain；不自动重跑未知版本。同一子 Run 的已成功版本重用原回执；新子任务重新使用其固定输入清单 |
| 父子终态 | 无当前版本发布凭证的 code 不能成功；存在未知子任务的主 Run 不能报成功，恢复动作为 check_result；其他未完成子任务使主任务 blocked |
| 停止/过期 | 主任务停止、失败或等待过期时结束活动子任务和交互；执行代次检查阻止迟到回调恢复已结束任务 |
| 预算 | 模型调用数、工具调用数、累计执行时间与模型积分预算由整棵任务树共用，不因委派重新获得额度；等待不累计执行时间 |
| 人工审阅 | agent_interactions.kind/subject 绑定成果与版本；读取成果与提交回答均检查版本。接受不修改成果、不自动批准生成；停止取消任务树 |
| 事件 | 子事件投影至根会话 SSE 游标，同时保留子 runId、parentRunId、rootRunId；前端拒收比已知子事件更旧的快照 |

模型/工具调用数与执行时长沿用后台运行策略，接受任务时冻结。人工等待沿用 24 小时期限；过期不自动续跑。委派输入最多 16 项，装载总量不超过 96 MiB；沙箱继续使用现有 CPU、内存、时间、输出及路径约束，不开放网络、凭据或安装依赖。

主 Agent 的媒体计费 POST 未知结果处理不变：不自动重发；媒体归档、素材引用、画布保存各自保留真实状态。本次没有修改 Worker 写画布的边界。

## 记忆

新增 `agent_explicit_memories`，作用域为用户跨画布偏好 `user` 或当前画布规则 `canvas`。manage_memory 必须引用当前用户正文中的明确保存/修改/忘记指令；不能从附件、工具输出、历史摘要或普通临时偏好取得写入授权。服务端识别的是有限的中英文直接指令形式，复杂措辞可能被拒绝，不是任意自然语言意图分类器。

写入采用归属检查、用户级事务锁与 expectedRevision；删除保留递增版本的空内容墓碑。每个作用域最多 64 条（包括墓碑），单条内容最多 4000 字节。运行段启动注入最多 128 条索引、4096 字节正文，余下正文按 list_memories 每页 16 条读取。修改后的工具结果优先于旧快照，模型策略禁止用历史摘要复活已删除项。

新通用运行不调用旧成功路径的自动记忆提取；已有 Mem0 检索、管理接口与历史数据保留，旧执行快照兼容。显式记忆通过本次新增工具维护，未新增后台编辑器，也未把历史 Mem0 条目自动迁移为显式记忆。

会话摘要只服务上下文压缩；工程 README/源码保存在代码版本；TODO 是可选计划。这三类数据都不会自动写成长期偏好。

## UI 与 API

主时间线按真实消息顺序穿插正文、公开思考、连续工具活动与子任务卡。连续活动默认折叠成功项，运行/失败默认展开；即使手动折叠也保留状态。子任务卡显示真实状态、按需步骤与 TODO，待答问题和已发布文件保持可见。

审阅先通过 `GET /api/v1/agent/interactions/{id}/subject` 读取授权成果；读取失败时禁止接受，允许重新读取。回答继续使用既有 interaction response 接口和幂等 requestId。OpenAPI 及生成 TypeScript 类型同步维护。

保留既有 AgentOrb 尺寸、入口、入场动画、GradientFloor 和主题切换，复用 Beui / Beautiful UI 控件。没有新增独立 Plan mode、虚构进度或常驻操作说明。

## 本地启用与验证

代码已落地并于 2026-11-13 在当前开发实例启用：本轮核对开发库已是 00064，使用新构建的正式 migrate 命令幂等确认后，已重启 Go API/Worker（8088）及 Web（3030）。其他环境启用时使用仓库既有流程 `make migrate`，随后重启 Go API/Worker 与 Web。需要原有 Pi runtime 构建和离线镜像 `opengencanvas-skill-runtime:local`（`make skill-sandbox`）；Docker 不可用时返回真实运行环境错误，不降级到宿主机执行。迁移存在委派或显式记忆数据时拒绝直接 Down。

测试入口：`python3 tests/integration/test-agent-orchestration.py`；`--creative` 选择短剧委派场景；`--browser --creative` 提供正式画布路由的隔离夹具。启用短剧角色前需应用 Goose `00074` 并更新 Go API/Worker。验证结果、模拟边界及未覆盖项见 [验收记录](verification/agent-orchestration.md) 和 [短剧委派验收](verification/agent-creative-delegation.md)。
