# tamen-web 节点接入：接口与契约核对

核对日期：2026-10-30。本文以本仓库实际入口、OpenAPI、Go 校验/Worker、迁移及本地 `tamen-web` 源码为依据。官方文档可证明协议声明，不能证明当前账户权限或真实生成质量。没有调用付费生成接口。

当前进度：图片工具、分层和多结果已接入；音频保持一个节点，已接入三模式生成、波形/裁剪及音色库、试听、收藏、录音/上传克隆。2026-10-31 接入完整 3D 导演台：场景、角色/姿态/动作、道具、全景、多机位、截图、角色运动、运镜路径、时间线和视频导出。音色后续完善按用户要求延后。各批次实测见 [图片](verification/canvas-image-operations.md)、[分层](verification/canvas-image-layers.md)、[音频素材](verification/canvas-audio-tools.md)、[音频生成](verification/canvas-audio-generation.md)、[音色库](verification/canvas-audio-voices.md) 和 [导演台](verification/canvas-director-desk.md)。

## 已确认范围

- 图片工具完整接入：重绘、消除、标注、增强、扩图、多角度、打光、裁剪、抠图、分层、宫格切图，以及预览和下载。
- 音频是一个 `audio` 内容节点；语音、音乐、音效是内部模式。包含波形、裁剪、多结果和音色库、试听、收藏、录音/上传克隆、管理。
- 3D 导演台是一个独立内容节点；场景、角色/体型/姿势、道具、全景背景、多机位、截图、角色运动、运镜路径、时间线和视频导出全部纳入。
- 图片处理和音频裁剪保留来源，创建结果节点及来源边。分层保留可编辑文档，合成另产图片。导演台保留场景，截图/导出另产图片/视频。
- 先完成接口与契约，再补图片常规工具、统一音频节点、完整分层和完整导演台。分批验收，未实现项不算完成。

## 首批核对时的真实链路

下表仅记录接入前的缺口；当前合同由后续批次及对应验收记录替代。

入口为 `apps/web/src/pages/canvas/canvas-page.tsx`。节点规则在 `pages/canvas/editor/nodes`，视图/工具在 `pages/canvas/components/nodes`，任务由 `use-image-generation` 与 `internal/generation` 接入。正式 HTTP、模型、画布校验分别由 `internal/httpapi`、`internal/models`、`internal/canvas` 负责。

| 合同/入口 | 当前可用内容 | 接入约束 |
| --- | --- | --- |
| `GET /api/v1/models` / `PublicModel` | 已发布图片、视频模型；修订、参考输入数量、合法参数 | 目前没有音频和 operation 能力；不能按显示名判断支持扩图/分层 |
| `POST /api/v1/image-tasks` / `ImageTaskInput` | 账户 requestId、画布 revision/租约、节点、模型修订、提示词、图片/视频素材 ID、标量参数 | 参数严格等于模型模板字段；不能往 parameters 塞选区、图层或任意供应商 JSON |
| `ImageTask.result` / APIMart `Task.ImageURL` | 单个归档素材 | 解析器/Worker 和 `image_assets.task_id UNIQUE` 都是单输出；改响应数组远远不够 |
| 图片 crop/annotation/repaint 上传接口 | 来源检查、正式素材、上传回执 | 原位工具可复用现有权限、幂等、保存边界 |
| `POST /api/v1/media-assets/upload` | 图片、MP4、MP3；视频截帧、裁剪、音画分离 | 衍生来源当前固定为视频；不接受音频裁剪、导演台导出或分层合成用途 |
| `GET /api/v1/audio-assets/{id}` / `AudioAsset` | 账户授权 MP3、Range、下载 | 尚无 WAV、PCM、时长/采样信息、生成任务关联 |
| CanvasNode / CanvasNodeData | text/image/video/audio/group/storyboard；data JSONB，单节点 128 KiB | 不存在导演台/图层文档；audio 禁止 prompt、generation、taskId，也禁止普通输入/输出边 |
| 画布 batch/lease/save-requests | 一节点一行、边、素材引用、revision 与回执同事务 | 所有新增功能继续遵守；不新增第二份可写整图 |

`audio` 当前只有素材用途，视图暂组合在内部渲染注册中；升级后应成为一个可创建内容节点，不把 tts/music/sound-effect 注册成三种节点。既有 MP3 节点需要兼容恢复。

## 图片操作逐项核对

| 工具 | tamen-web 行为与协议 | 本仓库接入结论 |
| --- | --- | --- |
| 裁剪、标注、宫格切图 | 本地处理，上传后创建结果 | 已有正式链路；保留并回归原图、来源边、撤销/重做和刷新 |
| 重绘、消除 | 透明参考图/提示词生成；本仓库另有蒙版外合成保护 | 不回退已实现的原图保护；核对单参考图能力 |
| 多角度、打光 | 控件映射为参考图生成输入 | 已迁入；继续复用现有工作区与生成 operation |
| 增强 | 在原提示词后追加细节/清晰度/质感要求 | 可复用现有单参考图请求；本批接入，保留原图并新增结果，不声明专用超分 |
| 扩图 | 拖动外框/原图、选择比例；`imageProcessing.method=expand` 及几何参数由参考项目后端消费 | APIMart 已读文档没有对应 `imageProcessing` 请求字段；需要实现实际参考图准备与生成后处理，不能只改比例或丢弃选区 |
| 抠图 | 复用参考后端 layer-decompositions，提取主体 | APIMart Seedream Pro 有对应分解能力；需先归档全部输出并明确选中前景，不能把第 0 张底图当抠图结果 |
| 分层 | 框选/指令分解；移动缩放图层、单层重绘、拖出独立图片、合成 | 多结果任务、图层文档、素材引用、编辑修订和合成要一起落地；与抠图共用分解执行 |

### 已确认的 APIMart 协议

来源：[Seedream 5 Pro](https://docs.apimart.ai/en/api-reference/images/seedream-5-0-pro/generation)。仍使用现有 `/v1/images/generations`，不直接照搬参考项目的 `go/ai/images/layer-decompositions` 内部 URL。

- `layer_decomposition=true` 要求单张 PNG/JPEG；输出为底图加最多 16 个透明图层。结果位置、叠放次序与 URL 数组必须对应保存。
- `background=transparent` 是已有 alpha 输入的单图编辑能力，不能据此把普通照片生成请求伪装为抠图。
- 普通生成只有一张，分层是例外；普通请求的数量控件不能放宽为批量生成。
- 文档未声明任意 `imageProcessing` 对象；扩图选区仍需自己的服务端实现与验证。

发现并修正一项旧目录错误：Seedream Pro 的 `ratio=9:21` 不在当前文档范围。模板修订提升为 `apimart-2026-10-30-v3`，只收窄该模板，不修改其他模型。旧节点保留输入，以既有 revision 冲突处理；管理员过去若覆盖允许/默认值为 `9:21`，必须显式修正覆盖后再使用，不自动改写其配置。已接受任务继续消费原加密协议快照。

### 第二批已落地合同

- 公开模型的 `imageOperations` 由已适配的内置模板发布；第二批由 Seedream Pro 的 `apimart-2026-10-30-v4` 发布 `expand` / `cutout`；第三批修订为 v5 并增加 `layers` / `layer-redraw`。客户端不按模型名判断，管理员不能扩大模板能力。基础图片生成数量仍为一张。
- `ImageTaskInput.imageOperation` 与 `CanvasNodeData.imageOperation` 使用同一份生成类型。扩图为 `{kind, sourceAssetId, frame: {width, height, x, y}}`，抠图不带 frame。任务接受时，在现有画布行锁下核对已保存节点、来源边、真实素材尺寸与模型修订，再冻结有效输入和加密协议；不把操作塞进 parameters。
- 扩图四角调整留白、拖动原图、尺寸和比例均消费真实几何。宽高为 32..4096，面积不超过 4,194,304，宽高比不超过 16，原图必须完整容纳且至少增加一边。服务端按位置准备透明 PNG；生成后恢复目标尺寸，并原位复制原图像素。上游最低尺寸通过等比放大请求满足，最终素材仍为选区尺寸。
- 抠图将一个授权素材准备为 PNG，使用 `layer_decomposition=true`、`size=auto`。来源面积为 262,144..36,000,000；返回底图和最多 16 个前景。前景必须是有可见内容且含透明像素的 PNG，不能把不透明底图当抠图成功。
- `ImageTask.outputs` 有序保存稳定 ID、素材、角色、层名、层序与可选的 0..1000 边界。Goose `00028` 解除图片素材的一任务一素材限制，新增 `image_task_outputs`；供应商地址只存加密检查点。所有结果归档完成才返回成功，多结果归档恢复不会重新生成。
- 结果选择保存为 `CanvasNodeData.outputSelection={taskId, assetId}`，与 node.assetId 同批保存。Go 检查成功任务归属、结果成员和抠图前景角色；正式读取、撤销/重做、刷新及下游引用沿用所选素材。`result` 继续兼容单图和旧任务，抠图默认第一个前景。
- 配额按实际输出数和每张素材的字节上限预留，接受抠图时按最多 17 张保守预留；归档清单确定后收敛到实际数量，部分归档计入已用量，余量继续预留。不能按一张图接受却归档 17 张。

使用：后台先启用受支持模型，选中已有图片打开扩图或抠图，调整后显式生成；多前景结果在选中结果节点时切换。没有可执行模型、尺寸非法、保存失败或租约冲突时显示错误并阻止继续提交。打开工具、选结果和刷新不产生付费请求。

### 第三批：完整分层合同

多结果基础、框选/指令分解、图层编辑、单层重绘、取出和合成已接入：

1. 模型 operation 能力由内置、已适配的协议发布；公开目录只返回已实现 operation 及其输入约束。管理员只能缩小范围，前端不能按 `Seedream` 名称猜测。
2. 扩图数据单独建模为来源素材、目标像素尺寸、原图放置矩形和输入版本；最终字段同步 OpenAPI、Go、生成 TS。服务端以真实素材尺寸复核矩形，实际生成需消费该几何，不能仅保存在 UI。
3. 分解任务持久化有序输出：稳定 outputId、assetId、角色（底图/前景）、宽高、层名、层序、边界框。供应商 URL 只进入加密归档检查点。所有必要输出归档成功后才能标记成功。
4. 扩展现有媒体任务的执行与归档，不复制第三套调度器。多输出须先通过 Goose 解除一任务一素材限制并增加输出唯一约束；历史 `result` 保持兼容。迁移编号在实施时按仓库最新编号分配。
5. 图层编辑文档保存 assetId 与变换/层序；任务输出为不可变输入，编辑修订独立。本批文档严格限制为底图加最多 16 个前景，体积受单节点 128 KiB 限制，直接使用节点 JSONB 与画布 revision，不另建可写整图或文档表；未来大文档再引入专属版本记录。节点只写素材 ID，不写 URL/Base64，不绕过现有节点与素材引用事务。
6. 不把所有图层塞进普通 `generation.parameters`。合成产物是新图片；原图、已归档图层和旧任务保留。

## 一个音频节点的接口边界

参考项目的 `resolveAudioGenerationMode` / `audioConfig.paramsByMode` 已经把内部模式合并。静态目录目前可见 Gemini TTS、Lyria 音乐；这不代表所有模型都支持三模式或克隆。

| 能力 | 核对结果 | 实施合同 |
| --- | --- | --- |
| 模式 | `tts` / `music` / `soundEffect` | 只扩展 `audio` 的专属数据；按模式保留输入/模型/参数草稿，模式切换不清空其他草稿 |
| TTS | [APIMart TTS](https://docs.apimart.ai/en/api-reference/audios/tts) 提供 `/v1/audio/speech`，直接返回音频字节 | 不能套用异步图片 task-id 响应解析；冻结模型、音色、语音文本及实际生效参数，归档完成才成功 |
| 音乐 | [Flow Music](https://docs.apimart.ai/en/api-reference/audios/flow-music/music)、[Suno](https://docs.apimart.ai/en/api-reference/audios/suno/overview) 有独立异步协议 | 选择首个可用模板后逐字段适配，独立轮询地址；不能当图片 `/tasks` 通用返回 |
| 音效 | [APIMart Suno Sounds](https://docs.apimart.ai/en/api-reference/audios/suno/sounds) 提供 `/v1/music/generations/sounds`，使用音乐任务轮询；[ElevenLabs](https://elevenlabs.io/docs/api-reference/text-to-sound-effects/convert) 为另一候选 | 可在现有 APIMart 连接下逐字段适配 Suno，尚未发布可执行模板；不能复制 ElevenLabs 的时长/循环参数到 Suno |
| 音色库/克隆 | tamen 使用 `ai/audio/voices`、`ai/audio/voice-clones`、`go/jobs`；本仓库不存在这些后端 | 本地音色 ID 与供应商 ID 分离，官方音色按协议发布，私人音色按账户归属；克隆接受/状态/预览、元数据修改、收藏、删除都要有真实保存合同 |
| 录音与裁剪 | tamen 使用 Web Audio，裁剪为 PCM16 WAV | 扩展音频内容校验、存储类型、元数据及上传用途；录音授权失败可见，释放麦克风/AudioContext/对象 URL |
| 多结果 | 参考节点有结果列表/展开试听 | 使用有序任务输出与活动输出 ID，不新建三个模式节点；刷新后恢复所选结果 |
| 连接与引用 | 当前后端禁止 audio 普通连线 | 文本输入、参考音频、音频裁剪来源边分别验证；只为支持相应音频输入的模型开放，不能全局放宽连接 |

克隆为独立显式操作，有自己的稳定 requestId、用户授权记录、供应商绑定及状态。未知计费请求不自动重发；试听现有样音不创建新克隆/生成任务。音色删除不破坏旧任务快照和历史音频。

音频初期输出以 MP3/WAV 完成正式校验与读取；供应商原始 PCM 必须包含可靠采样参数再封装/转码。不能给未知二进制数据改 MIME 后保存。音色关联、模式草稿、录音样本和任务输入同步归属校验。

## 3D 导演台的保存与导出合同

源码入口为 `nodes/director-desk/director-desk-node.tsx` 和 `features/director-desk`。本地相邻 `3d-director-desk` 工程有模型资源，但不直接把参考静态 CDN URL 固化进节点。

- 新增一种导演台节点，使用专属、带 schemaVersion 的场景文档。对象、角色/姿态、机位、角色运动、相机路径、时间线都属于文档；当前选中、飞行控制和播放进度属于临时会话。
- 草稿修订与应用修订分开。远端编辑文档和本地恢复身份都绑定账户/画布/节点；失去 lease 或版本冲突暂停写入。参考项目“写入 store 后立即 markSaved”的逻辑不能照搬。
- 图片连接使用明确的全景输入，存 image assetId；授权读取后生成纹理地址。截图集合与预览也只保存素材 ID。截图/视频导出添加正式来源边，不冒充生成参考输入。
- 截图先完成真实图片归档，再提交预览/镜头引用与结果节点；视频须将浏览器实际输出格式转为平台可接受格式后归档，失败保留可恢复状态。
- 打开完整工作区时加载 Three 编辑器，普通节点只显示静态预览；关闭释放 WebGL、纹理、播放器及录制资源。不为每个导演台节点创建完整场景运行时。
- 姿态、运动、时间线与视频全部在范围内；先做静态场景不是删减运动阶段。相机截帧与视频导出是本地渲染产物，不自动发起 AI 生成。

## 保存、错误、权限与验收

新媒体操作继续使用本仓库 owner + canvas revision + lease generation 边界。先保存输入/结果节点，再提交正式任务；River 与业务接受同事务。相同账户 requestId 只能恢复相同请求，未知 POST 不自动重发。Worker 只保存任务/素材，不改节点 data，不复活删除节点，不覆盖新输入。

| 批次 | 必须交付的验证 |
| --- | --- |
| 第一批：核对、增强、单参考图筛选（已完成） | 正式工具注册；可选指令映射；可执行单参考图模型；原图不变、新结果与来源边；保存/未知响应/拒绝/撤销/接管；真实路由与正式保存 |
| 第二批：扩图、抠图、多结果（已接入） | 选区几何真正进入输入；非透明图不能冒充抠图；多输出/部分归档失败不产生假成功；输出尺寸/alpha、结果选择保存与任务身份 |
| 音频 | 单节点模式恢复、语音标记与有效参数、克隆归属/幂等、真实格式/波形/裁剪、音色删除后历史读取 |
| 第三批：完整分层（已接入） | 输出对应/层序/边界；编辑、单层重绘、拖出与合成；引用索引/修订同事务，失败回滚 |
| 导演台 | 场景及路径/时间线刷新恢复；lease 接管与草稿冲突；截图/视频归档与来源边；重资源释放 |

权限、持久化、配置约束必须使用真实隔离 PostgreSQL；生成链路使用模拟供应商 + 真实 River 验证，再单独记录真实供应商付费验证。浏览器不能模拟保存响应。全批完成情况见对应 `docs/verification`，不得用本文的接口设计代替运行验收。

每项实现同步修改实际契约、生成 TS、Goose、架构和使用说明；导演台继续使用节点 JSONB，不新增独立可写文档表。

## 第四批：音频素材与裁剪

仍只有一个 `audio` 节点，上传 MP3/WAV 或已有视频分离音轨后选中即可试听、查看波形、裁剪和下载。尚未开放空音频生成入口或三模式草稿字段，不把本批素材功能当作三模式生成已完成。

Goose 00030 放宽 `audio_assets.content_type` 为 MP3/PCM16 WAV；文件上限仍为 32 MiB。RIFF 长度、fmt/data 区块、声道、采样率、字节率和帧对齐均按真实内容校验。新用途 `trim-audio` 只接受 WAV，来源必须是同画布下当前授权音频节点及其素材；保留既有视频 `separate-audio` 合同。音频只新增 audio→audio 的 `source-media` 来源边，不开放普通引用边。

波形选中后按需解码，裁剪使用真实选区导出 48 kHz、PCM16 单/双声道 WAV；超过 32 MiB 的导出要求缩短选区。为限制全量解码内存，波形与裁剪限 10 分钟，较长原文件可继续原生播放/下载。解码异常、读取失败、保存冲突均显示反馈；关闭、取消和失去编辑资格后丢弃晚到结果并关闭 AudioContext。

复用原视频编辑的上传/画布保存流程为媒体编辑模块，冻结字节、requestId、来源身份与结果节点 UUID。未知上传响应只能按原输入恢复；已插入后重试仅提交原串行画布保存，不重新裁剪或上传；撤销/删除不复活节点。结果到达后通过一个正式 batch 保存节点、来源边、素材引用索引和 revision，源音频保留。

## 第五批：单音频节点三模式生成

`audio` 成为正式可添加内容节点，内部 `tts` / `music` / `soundEffect` 共用节点类型、编辑器和媒体任务生命周期。活动提示词/模型/参数继续使用节点原字段；`data.audio={mode,drafts}` 仅保存最多两个非活动模式草稿，切换保留每种模式的输入、模型修订和参数。文本来源边允许连入音频；图片、视频与音频参考输入继续由已适配协议限制，当前三个模板仅接收文字。

新增 `POST/GET /api/v1/audio-tasks` 与单任务读取，复用既有 `image_tasks`/River 的事务调度、账户幂等、租约和配置快照。Goose 00031 新增 `audio_mode`、`audio_assets.task_id` 和 `audio_task_outputs`；三模式不是三种节点或三套队列。语音使用 GPT-4o Mini TTS 的六种官方音色与语速，音乐使用 Suno 灵感模式/纯音乐，音效使用 Suno 单次/循环；完整参数与本批边界见 [音频模型配置](model-integration.md#2026-10-30音频三模式模板)。

语音 WAV 先写入冻结存储位置再进入 saving；提交后检查点失败，恢复仅从稳定对象读取原字节归档，无对象证据则保留 uncertain。音乐和音效只轮询 `/music/tasks/{id}`，结果 URL 仅进加密检查点，全部有序输出归档后才成功，输出下载不带供应商头。`outputSelection` 与素材 ID 同批保存，重新轮询和刷新保留选择。Worker 不改节点输入；晚到结果不覆盖新模式草稿或重建删除节点。

## 第六批：音色库、试听、收藏与克隆

已接入一个音频节点中的语音音色库：按当前模型筛选、搜索、收藏、试听与缓存复用、私有音色重命名/移除、浏览器录音或 MP3/WAV 上传克隆。GPT 保留六种固定音色；新增后台可启用的 MiniMax 原生 Speech 2.8 HD，真正消费官方/自有克隆音色，不把 Suno 音色绑定到 GPT。

音色与收藏在 Go/PostgreSQL 按账户保存；节点只存本地音色 ID，跨模式和刷新恢复。克隆与试听都有相同输入的请求回执/队列，运行密钥和真实音色 ID 不进入画布或 River Args；账户、画布版本、队列事务、权限和历史读取已纳入验证。试听为显式可能计费操作，查询、收藏、选用、保存和克隆本身不自动合成试听。上游未使用克隆 7 天清理、无法查询未激活音色的限制据实显示，未知提交不自动重发。

录音/上传、试听、选用、刷新、窄屏与键盘验收见 [音色库验收](verification/canvas-audio-voices.md)，供应商配置与样本约束见 [配置合同](model-integration.md#2026-10-30音色库与-minimax-原生语音)。导演台保持原有后续批次范围，本批没有新增导演台实现。
