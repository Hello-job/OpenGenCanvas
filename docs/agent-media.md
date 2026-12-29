# Agent 媒体生成与审批

下文使用现行工具名。自 tools-v9 起，完成工具、操作流、保存依赖、持久人工等待、同 Run 恢复与真实 SSE 以 [Agent 运行合同](agent-runtime.md) 为准；下文保留早期接口与接入背景。新流程不会在媒体待批准、生成或画布结果未保存时将整轮标为成功。


2026-10-26。此文说明基础媒体审批合同；画布的新行为以 [Agent 画布工具](agent-canvas-tools.md) 为准。此文最初对应 tools-v4，替代早期“Agent 仅交付文字草稿”的能力说明。推理仍读取 `/admin/agent`；图片、视频仍读取 `/admin/providers` 和 `/admin/models`。本轮没有修改 DeepSeek 的数据库配置，没有真实供应商调用。

## 使用

画布底部 Agent 按钮打开可拖动浮窗。输入区固定显示 DeepSeek，不提供推理模型切换；后台可维护更广的推理配置，当前公开 Agent 目录仅返回启用的 DeepSeek 兼容配置，新会话使用排序首项。Skill 从选择器添加到当前输入，可通过行内 × / Backspace 删除；发送被接受后清空，下一次输入、刷新或打开历史会话均不自动沿用。发送失败或结果未确认时保留本次选择。历史运行和消息保留原 Skill 快照。生成模型使用 Beui 图片/视频页签，多选候选模型，默认全选当前可执行项；媒体候选与权限可为下一轮修改。活动执行和未确认的发送结果会锁住选项。

手动模式下，`ogc_create_media` 仅保存提案。卡片列出模型、提示词和全部有效参数，用户可以批准本次或拒绝。批准后才创建媒体业务任务与 River 作业；拒绝不会发送供应商请求。批准不改变以后各轮的权限。自动模式下，用户在输入区选择自动并发送后，每轮最多发起 4 个请求。独立媒体直接入队；画布套图先由页面保存输出节点和提示词，再携带当前画布版本及租约提交，不因刷新重发上游请求。自动不是无限重试权限。

媒体卡片独立于文字运行状态轮询。文字“已完成”不表示媒体已生成；只有文件归档与素材记录都成功，媒体卡片才显示“已保存”。图片可预览、下载，视频支持 MP4 播放、Range 请求与下载。电商套图按实际请求逐项准备并保存输出节点，然后将提案和输出节点绑定；其它媒体请求仍保留在会话，不自动完成 Todo。工具回执保留当时的接受结果，当前状态以媒体卡片为准。Todo 和媒体请求通过工具 Step/事件的 taskId、stepId 关联。

## 配置与持久化

| 设置 | 权威来源与存储 | 默认/合法值 | 保存与生效 | 消费与验证 |
| --- | --- | --- | --- | --- |
| 推理模型 | 已启用的后台 chat 配置；现有 session/run 模型字段 | 公开目录 ID/修订 | 发送时固定到会话，运行冻结连接 | 原 Pi/Go 合同与已有真实数据库测试 |
| Skill | Go 内嵌审核目录，ID/修订与加密指令快照 | 原有八组技能，可不使用 | 仅当前输入使用，接受后清空；会话保留最近一次记录，本轮冻结；前端不上传任意指令文件 | Pi 系统指令，原技能集成测试 |
| 图片/视频型号 | `GET /agent/media-models` 的启用目录，`media_options.imageModels/videoModels=[{id,revision}]` | 当前可执行项默认全选；每种最多 256 项，空数组禁用此类型 | 未发送前仅内存草稿；接受运行时与会话默认值同事务保存，当前运行冻结选择 | Go 校验归属类型、可执行状态、修订；PG 测试覆盖过期审批 |
| 生成权限 | session/run `media_options.permissionMode` | 缺省 manual；仅 manual/automatic | 发送时持久化；既有轮次不受后续选择影响 | Go `ogc_create_media`，PG 验证批准前无任务、自动入队、幂等覆盖权限 |
| 媒体参数 | 后台模板与缩小范围后的字段；`agent_media_requests.parameters` | 模板有效默认值，模型仅可覆盖已声明字段 | 提案保存前校验；批准时在配置锁下再次校验 | 既有模型校验器、模拟供应商 payload 验证 |
| 审批决定 | `agent_media_requests.status/revision` | pending→approved/rejected/cancelled | 独立 POST、确切 revision；409 重读，不自动重试写入 | 用户归属/CSRF/状态锁；PG 原子性与重复批准测试 |
| 请求数量 | Go 工具规则 | 每 Run 默认 4 个（平台可配置 1–32），包括被拒绝请求 | 服务端冻结配置上限；现有账户活动媒体任务上限 20 继续生效 | PG 测试第 5 次不创建请求 |

Goose 00020 给媒体请求增加画布和目标节点关联；Goose 00014 添加 `agent_media_requests`、`video_assets`、session/run 的 `media_options` 和 `image_tasks.kind`（旧行默认 image）。不用 AutoMigrate。部署前执行 `make migrate`，构建 runtime 并重启 Go；本轮迁移只在隔离验收数据库应用。业务规则在 Go，前端不含连接密钥，也不将配置缓存到浏览器持久存储。

## 接口与数据流

- `GET /api/v1/agent/media-models`：公开媒体目录；执行服务未配置则禁用全部型号。不返回密钥、连接地址或管理字段。
- `POST /api/v1/agent/runs`：新增可选 `mediaOptions`，与文本一起参与幂等 hash。相同 requestId 修改权限/型号返回 409。已发送/结果未知的请求保持原请求体。
- `GET /api/v1/agent/sessions/{id}/media`：当前账户会话请求及最新生成快照。
- `GET /api/v1/agent/canvases/{id}/media`：仅返回当前账户拥有的画布的媒体请求与任务状态，供刷新恢复。
- `POST /api/v1/agent/media/{id}/canvas-submit`：依据画布版本与租约绑定已保存节点；校验参考图、模型、参数和提示词，业务任务、节点 last_task_id、River job、请求状态和事件同事务提交。
- `POST /api/v1/agent/media/{id}/decision`：`{revision,approve}`。同一原版本的同一决定可重复确认，矛盾决定或过期版本 409；读取失败时 UI 禁止审批。
- `GET /api/v1/video-assets/{id}`：账户归属检查、private/no-store、nosniff；只暴露本地归档 URL，不暴露上游签名 URL。
- `ogc_create_media(kind,prompt,modelId?,parameters?)`：只能使用本轮用户选定的候选模型；同类多候选必须传 `modelId`。Agent 先比较 `list_available_models.media` 返回的能力说明、参考图数量、字段默认值与合法范围，选择适合本次要求的模型；服务端检查其在候选内，禁止任意 modelId、权限或外部素材。若本轮选择了参考图，图片请求自动使用该素材。参数白名单来自有效模板。
- `get_media_result(requestId)`：仅可读取同会话的请求；不触发提交、批准或重新生成。

手动提案、工具回执、工具消息和 `media_requested` 事件共用工具事务。独立媒体自动模式在该事务内同时写入媒体任务和 River job；画布套图自动模式先保存提案，由页面完成节点保存后提交。手动批准锁定运行、请求、配置，并在同一 SQL 事务写入媒体任务、River job、审批状态及 `media_approved` 事件；任何失败全部回滚。`media_rejected`、`media_cancelled` 同样关联原工具 stepId。审批不自动重新启动 Pi，也不阻塞 Pi 进程等待用户。

媒体生成复用既有 images 队列与调度模块；`image_tasks.kind` 区分执行协议。原图片 HTTP 接口只返回图片，画布目录仍不开放视频执行。图片仍归档到 `image_assets`，视频独立 `video_assets`，不能作为图片参考输入。视频接受上限 256 MiB、MP4 容器与轨道尺寸结构校验；不宣称服务器完成了完整编解码验证。

## 执行范围及失败恢复

服务端接口支持在 `mediaOptions.referenceImageId` 指定当前账户拥有的图片素材作为本轮图片生成参考；接收时检查归属，提案与批准时检查型号及输入，生成任务再次校验素材归属。此字段不让推理模型读取图片内容。画布浮窗可上传商品图，也可从当前选区引用已有图片。每个生成提案动态对应一个输出节点，按实际数量调用排列工具；任务完成后页面在当前编辑租约下将素材引用增量保存。没有预先创建的四个空槽。

当前可执行图片：既有 APIMart 图片适配器。视频仅 APIMart Seedance 1.5 Pro 文生视频，模板 ID `apimart:seedance-1.5-pro`，上游 ID 修正为 `doubao-seedance-1-5-pro`，模板修订为 `apimart-2026-10-26`；未修改数据库中的管理员启用/连接记录。协议依据：[官方生成接口](https://docs.apimart.ai/en/api-reference/videos/doubao-seedance-1-5-pro/generation)、[官方任务轮询示例](https://apimart.ai/zh/blog/get-started-wan-2-5-preview-quick-guide)。其他视频型号保持不可执行，暂不支持参考图、首尾帧、上传文件或多 Agent。

实际提交仍使用已有公网 DNS/IP 固定、禁私网/代理/重定向客户端。媒体任务在被接受时冻结加密连接及有效输入。批准前的配置修改会重新校验或使审批失效；已接受的任务继续使用原快照。存储/轮询允许按现有队列恢复，计费 POST 结果未知则 uncertain，不自动重发。

停止/失败/进程中断会取消本轮未批准请求。已接受的媒体任务不可用“停止 Agent”撤回；界面对此有按状态提示。刷新时读取服务端画布、节点 last_task_id 和提案；未确认的提交需要核对回执并复用原请求，已接受任务不重复提交。节点被删除、内容被修改、画布版本冲突或租约失效时停止自动写入，不重建节点。审批响应丢失后先 GET 核对，服务端幂等保护再次明确确认。后续想重新生成必须由用户发起新要求。

## 验证

见 [本轮验收记录](verification/agent-canvas-ecommerce.md)。`TestAgentMediaIntegration` 使用隔离真实 PostgreSQL、Pi 子进程、River 入队、磁盘归档及认证 HTTP，全部供应商 transport 被模拟。正式前端路由在 3031、隔离 API 在 18191 演示；模拟 PNG 和 1 秒 MP4 仅用于交互验收，不能代表供应商质量或付费生成通过。

## 多模型候选与展示（2026-10-28）

`imageModels` / `videoModels` 使用现有 run/session `media_options` JSONB，不增加第二份文档或数据库列，因此无需新迁移。数组存在但为空时，不得回退到旧 `image` / `video` 单模型字段；未提供数组的旧 API 客户端继续使用旧单模型合同。前端首次选择默认全部可执行模型，已明确保存的选择（包括空数组）不会因目录刷新自动改变。读取失败、候选修订变化或停用时保留草稿、禁用发送，由用户重新读取并选择。

公开模型新增 `description` / `icon`：说明由审核模板的实际输入上限、分辨率/时长等有效参数推导，icon 是模型家族键，不是外部 URL。不会凭名称宣称未证实的画质、速度或费用优势。接受事务将候选元数据冻结到现有加密执行快照，Pi 系统上下文和 `list_available_models` 使用同一快照；工具查询不调用供应商。执行时仍核对当前有效模型、参数、输入及资源归属；配置变化不会静默替换候选或重试计费请求。

文本推理模型的图片输入上限取所选图片候选可支持的最大值；最终选中的生成模型必须单独满足实际参考图数量与参数限制。勾选、取消勾选、Tab 切换和目录刷新均不创建生成任务。

## 独立输出批量生成（2026-10-29）

电商套图的多张独立图片改用 `ogc_create_media_batch({items:[…]})`，每项沿用单张工具的模型、提示词、参数及参考图规则。工具一次接收 2–16 项，同时受该 Run 冻结的媒体总预算约束（默认 4）。单张或依赖前图结果的生成继续使用 `ogc_create_media`。

Goose 00027 移除 `agent_media_requests.step_id` 的唯一约束并添加普通索引。同一个工具 Step 对应多个独立请求；请求主键、generation_task_id 唯一约束保持幂等。整组通过校验才提交提案，任一项无效回滚所有提案/事件/排队作业。画布准备合并为一个版本化 Batch：参考素材只创建一次，新输出直接排列为网格，经过页面既有保存/租约协议提交，不额外要求出图后的排列批准。

新增 `POST /api/v1/agent/media/{id}/batch-decision`，请求体为 `{requests:[{id,revision}],approve,canvas?}`；`id` 是组内任一请求，requests 必须与该 Step 的完整请求集合一致。canvas 沿用 `AgentCanvasSubmission` 的画布 revision、页面 SessionID 和 leaseGeneration，单项 revision 取 requests 中对应值。服务端核对账户归属、完整集合、每个请求版本、节点输入、编辑资格与模型配置，四个业务任务、节点 last_task_id、审批回执、事件及 River 作业在同一事务内接受；任一项冲突全部回滚。重复发送原始集合与版本返回原任务，不新建计费请求。

手动模式一张确认卡展示整组数量、提示词、模型及参数，一次确认整组；自动模式整组准备保存后提交。前端保留整组提交锁与原始请求回执，未知响应不自动重发，409/423 继续遵守既有重读/暂停规则。批量工具等待全部任务终态及成功结果的画布保存后返回完整 requests；失败/未知项不冒充成功、不自动重做。成功项照常保留。

并发由 images 队列 worker 数及每个供应商连接的 `concurrencyLimit` 共同决定，不绕过后台限制。使用前先刷新页面，再发送新的创作要求；旧 Run 冻结的 Skill 资料与已接受任务不追溯改写。应用迁移、构建 Go/Agent runtime 并重启 API 后生效。验证见 [批量出图验收](verification/agent-media-batch.md)。

## 新生成节点避让（2026-10-29）

`ogc_read_canvas` 返回保存的视口和节点位置、尺寸，电商 Skill 先读取画布。实际准备节点时，Go 使用当前账户拥有的完整画布，不依赖模型读取的第一页目录。上传的新参考图先找空位，单张输出或整组输出优先放在参考图右侧，其次当前选区右侧，无参考/选区时使用保存视口的左上区域。候选位置受阻时沿纵向寻找最近的空位，节点之间保留 96 个画布单位。

批量输出按最多两列排列，使用整组矩形（包括内部间距）避让已有节点；重复生成会避开之前已经保存的结果。只设置新节点坐标，不移动已有目标和其他内容。生成结果仍通过既有增量保存协议写回；准备到保存期间出现版本冲突时暂停，不基于过期位置覆盖画布。无数据库或公开 HTTP 契约变化。


## 国内技能音频接入（2026-11-12）

普通创作 Agent 的 ogc_create_media 和批次现支持 kind=audio。MediaOptions.audioModels 保存明确选择的音频候选，空或缺省均禁用；不以恢复旧会话为理由自动启用。audioMode 由模型固定，voiceId 可选并沿用音色归属校验。配音/音乐/音效走同一媒体审批、预算、幂等与队列归档流程，画布音频保留 AudioConfig。工具 list_audio_voices 仅查询当前用户与所选模型可用音色；克隆音色仍走原生同意流程。
