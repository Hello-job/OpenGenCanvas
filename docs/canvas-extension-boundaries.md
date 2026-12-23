# Canvas 节点、工具、配置与状态职责

2026-10-23，继图片/视频视图拆分后的业务职责检查。本文描述已实现的边界；整体路线仍见 架构方案。

## 检查发现与修正

只拆 `ImageNode` / `VideoNode` 不够。检查发现通用 execution store 的提交类型仍是 ImageTaskInput，editor 命令仍直接实现图片任务接受/结果恢复；下载工具没有限定类型，画布编辑器直接拼图片下载 URL；持久化把非文本节点统一按图片结果计算尺寸和输出；连接预览另外重复媒体尺寸判断。

现在图片任务、结果、重试、历史入口与工具都有明确归属。视频不创建空任务 store，也不复用 ImageTask、ImageAsset 或图片 API。数据编码、模型类别和节点默认值分别声明；图结构、历史、模型字段算法及保存调度保留共用。

## 实际目录与职责

| 位置 | 职责 |
| --- | --- |
| `lib/canvas/nodes/image.ts` | 图片默认数据、模型类别、尺寸、端口、图片素材序列化/恢复/剪贴板校验 |
| `lib/canvas/nodes/video.ts` | 视频默认数据、模型类别、尺寸、端口、视频草稿编码；不保存/恢复图片结果或图片 taskId |
| `lib/canvas/nodes/text.ts` | 文本默认值、编辑字段、尺寸、端口与数据编码 |
| `lib/canvas/nodes/policy.ts` / `builtins.ts` | 纯规则接口与装配；重复注册报错，不依赖 React、HTTP 或状态 store |
| `components/canvas/nodes/image/` | 图片节点、图片编辑器、执行 context、生成记录、工具及视图定义 |
| `components/canvas/nodes/video/` | 视频节点、视频编辑器及视图定义；暂未接入的视频执行明确禁用 |
| `components/canvas/nodes/registry.ts` / `builtins.ts` | 装配 UI；`defineNodeView` 直接引用对应 policy 的尺寸和输入资格，避免显示与保存规则各写一份 |
| `components/canvas/tools/common.ts` | 复制、副本、粘贴、删除、撤销/重做等通用文档操作 |
| `components/canvas/tools/builtins.ts` | 汇集各节点定义的 tools 与通用工具，无图片/视频业务分支 |
| `lib/canvas/image/runtime.ts` | 图片任务绑定、提交恢复状态、任务缓存、结果对账与从任务恢复图片节点 |
| `lib/canvas/image/generation.ts` / `task-cache.ts` | 图片输入/引用规则、图片任务状态及乱序保护 |
| `hooks/use-image-generation.ts` / `use-canvas-image-data.ts` | 图片 HTTP/轮询生命周期、单图片任务订阅、图片生成阻塞条件 |
| `stores/canvas-image-execution-store.ts` | 每画布图片任务绑定与提交状态，提交类型明确为 ImageSubmission |
| `lib/canvas/editor.ts` | 文档命令与历史协调、节点规则调用、执行模块装配；不再含 ImageTask 类型或图片接受/恢复命令 |
| `lib/canvas/persistence.ts` / `save-controller.ts` | 按 policy 转换节点数据；差量、回执、租约、串行保存和恢复流程继续共用 |

旧 `canvas-execution-store.ts`、通用位置的 `generation.ts` / `task-cache.ts` / `generation-history.tsx` 已删除或迁移。没有保留兼容转发与双写状态。

## 状态交互

- `editor.document`：节点草稿、边、画布名称/视口与编辑历史。文本/图片/视频都属于同一张图，图操作保持原子性；没有为各类型再复制一套 nodes。
- `editor.session`：选择、编辑资格、hydration。
- `editor.images.state`：只存图片的 nodeId→taskId、提交中与原请求恢复信息。
- `editor.images.tasksKey`：图片服务端任务实体存入 Query，key 为 `canvas-image-tasks` 加画布页面实例 scope；进度不写文档。
- 公开模型目录：共用 Query。后台提供字段、默认值、范围和修订，前端不复制成两套模型目录。
- 弹层、搜索、数值草稿、指针和拖动预览：继续使用局部 React state/ref；裁剪选框由工具自身维护，未来重绘笔刷也应如此，按真实跨组件共享需求决定是否需要 store。

`editor.read()` 只提供文档、会话、公开目录快照，不再混入图片任务和提交状态。图片调用使用 `editor.images.read()`；图片命令在 `editor.images` 下。通用 ToolContext 只获得文档读取/受限编辑命令与宿主能力，不获得图片 store、QueryClient 或编辑资格写入口。

图片执行模块通过小型 host 接口读取文档/资格、请求结果对账、插入文档节点。宿主统一处理撤销历史和写入资格；系统结果不新增用户历史，undo/redo 后重新核对当前任务，已删节点不会复活。只读页面继续显示图片结果投影，不启动文档保存。

保存使用 `editor.snapshot()`；组装时将图片绑定传给各节点 policy。只有图片 policy 会编码图片 taskId 和素材；视频 policy 丢弃不属于自己的图片结果。服务端仍是一节点一行，不新增第二份可写文档。

## 配置与工具接口

`NodePolicy` 负责 `type / defaultName / createData / inputField / modelKind? / acceptsInput / size / outputPort / referencePort / serialize / restore / clipboard`。这些字段对应现有创建、编辑、连接、显示、保存、恢复和复制入口，不是待实现的空接口。

图片声明 `modelKind: image`，视频声明 `modelKind: video`。共用 ModelControls 接收明确的模型类别，只渲染该类别的公开字段；setModel、setParameter 再次核对类别。即使损坏草稿给图片塞入一个可生成的视频模型，图片输入构建也会拒绝。已有非法参数保留提示，不因目录刷新静默改写。

`NodeDefinition` 由各类型的 `definition.ts` 配置组件、编辑器、图标和可选 `tools / workspaces`。`defineNodeView(policy, view)` 关联纯规则。工具定义继续使用 `id / label / placements / nodeTypes? / mutates / shortcut? / disabled? / run`：

- 图片的 `image.download` 在 `nodes/image/tools.ts` 注册，限定 image；图片模块拼接下载地址，画布仅提供下载 URL 的浏览器能力。
- `forPlacement` 在展示时排除不适用于该类型的工具；`execute` 执行时再次检查节点存在、类型、写入资格和禁用条件。只隐藏菜单不是权限保护。
- 通用复制、删除等工具在 `tools/common.ts`；视频当前没有已落地的专属工具，不建立空 tools 文件，不显示图片下载。
- API 权限、素材归属和参数校验仍由 Go 执行，前端检查不能替代它们。

## 新增方式与实际限制

**已有节点新增工具**：在该节点目录实现工具，加入其 definition.tools；公共菜单和执行器自动消费。普通工具通过受限命令修改文档，自动沿用撤销/保存/只读约束。无需在 canvas-editor 中追加类型 switch。测试中的独立视频工具通过相同注册器完成编辑、撤销，并验证跨类型与只读拒绝。

**新增持久化节点类型**：先同步 Go 校验/OpenAPI/生成契约；NodeKind 从 SavedNode.type 派生。再实现独立 policy、节点/编辑器与 definition，分别加入纯规则和视图两个装配入口。默认值、编辑字段、模型类别、显示/连接尺寸及编码逻辑就近维护，不扩写中央编辑器分支。当前 v1 data 格式仍兼容旧画布，新增不同结构的数据需要正式合同，不能仅注册组件就声称可保存任意 JSON。

**新增执行能力**：需要独立视频任务/素材合同、服务端调度及视频执行模块，再由页面/编辑器装配。不会把视频塞进图片 submissions 或改成含大量可选字段的万能任务对象。公共宿主事务/历史与保存机制可复用；当前不为尚不存在的第二种执行服务建立通用插件引擎。

裁剪与重绘已在后续迁移中实现（见下文）；剪辑、3D 等复杂工具尚未实现。其工作区、异步素材操作、服务端任务及结果去向须按工具落地；已有注册接口不代表这些功能已交付。工具不能统一套用“覆盖原节点”或“另建节点”的默认行为。

## 本轮验收

- `pnpm format`、`pnpm check`：格式、lint、类型、50 项测试和生产构建通过。
- `python3 tests/integration/test-auth.py`：真实隔离 PostgreSQL、Go `-race`、账户/权限、模型、图片任务与画布保存事务、River 提交/回滚测试通过；结束自动删除测试库。
- 浏览器正式路由 + 隔离 Go/PG/River + 模拟上游：图片/视频菜单隔离、独立输入、图片参数与生成、授权下载、保存与刷新恢复通过；第二个页面保持只读，图片结果正常显示，视频无图片结果。
- 丢失已接受图片响应：用户修改提示词后主动重试，两次 POST 请求编号和请求体完全相同，服务端只有一个对应任务；新提示词保留，原任务结果正常归档，没有新增计费请求。
- 100/500/1000 节点逐字输入：每组只更新目标 CanvasNodeView，CanvasEditor 0 次，节点无重挂载，焦点/DOM/视口稳定。图片重试与结果到达没有触发 VideoNode 更新。

浏览器日志及脚本在 `.runtime/canvas-business-separation/`；精简数据见 业务拆分渲染记录。未调用真实付费供应商；视频模型参数有单元测试，测试浏览器目录未配置可用视频模型，不声称完成视频生成验收。


## 工具实现来源补充

用户已确定工具交互和样式优先直接复用本地 tamen-web。迁移单元是单个工具的面板、controller 和算法；根据实际需要复用，不把所有工具集中塞进图片/视频节点组件。来源与适配约定见 UI 组件来源。

裁剪已复用 CropPanel、useCropController、crop-geometry 及结果节点避让逻辑。用户明确确认其结果行为：保留原图，新建图片节点。参照 tamen-web，结果放在右侧空位并连接原图，节点与连线在同一次文档 commit 中创建、撤销和重做。其他工具的结果行为仍需逐一确定。

### 裁剪完整数据流

1. `nodes/image/tools.ts` 注册 `image.crop` 与 lazy workspace；图片选中工具按钮和图片菜单均可进入，视频不显示此工具。`ToolWorkspaceHost` 只持有当前工作区 ID/nodeId，稳定 open context 不传播裁剪状态给画布。
2. 工作区固定 source nodeId、assetId、页面 hydration；`use-image-crop-controller` 使用局部 state/ref 管理几何。拖动、比例与键盘操作不修改图、不产生保存或历史。
3. 确认导出 PNG，调用通用 `save-controller.beforeOperation()` 续租并提交此前编辑。读取到当前服务端 revision 后固定 requestId、上传字节和输入；失败重试保留这三者。
4. `POST /api/v1/image-assets/crop` 接收 multipart input/file。Go 在同一画布锁下检查 owner、lease generation、revision、原节点当前 assetId 及素材归属；校验完整 PNG、30 MiB、70M 像素及不大于原图。素材落盘后，image_assets 与上传回执同一 PostgreSQL 事务提交，无 River/计费生成任务。
5. 结果返回后再次检查页面、资格和原图身份，通过 `editor.commands.insertNode(node, sourceId)` 一次创建新图及连线。保留原模型草稿，清空新节点提示词，不为任意裁剪比例编造后台不支持的模型参数。节点展示尺寸由裁剪结果真实宽高决定。
6. 节点仅以 assetId 进入原有增量保存，服务端聚合读取按归属补齐图片元数据及地址。等待 flush 完成并复核页面资格后关闭工具、聚焦结果；保存失败保留结果与恢复草稿，重试只 flush，不重复上传或创建。401/400 显示错误，409/423 暂停写入；关闭已插入的工具返回画布继续处理保存状态。
7. 原图被替换/删除、画布重载、失去编辑资格或工作区卸载后，不应用迟到上传响应。撤销只删除节点与连线，保留素材供重做。确认前取消无上传、无图修改；上传中禁止重复提交/关闭并启用离开保护。

### 服务端与存储边界

- `internal/assets`：图片素材实体、裁剪上传和回执；generation.Asset 为该实体的类型别名，现有生成/下载路径保持兼容。不是将裁剪当作图片生成任务。
- `canvas.AuthorizeImageEdit`：复用画布锁及租约检查，校验持久化原图身份；不写节点 data。
- Goose `00009_image_uploads.sql`：image_assets.task_id 允许 NULL，新增账户范围上传回执。Down 在仍有独立素材时拒绝执行，避免破坏已保存图片。OpenAPI 与生成 TS 已同步。
- 上传回执可在租约变化后按同输入恢复已归档素材；恢复回执不授予编辑资格，新节点保存仍须通过当前画布租约与 revision。
- 文件系统与 PostgreSQL 不能原子提交。文件先持久化，再提交元数据/回执，失败或关闭工具可能留下未引用文件/素材；不自动删除，以免破坏未知提交结果、浏览器恢复或撤销重做。当前未实现垃圾回收，后续 GC 必须覆盖回执、任务、草稿恢复窗口和素材引用，不能按“当前图没有引用”直接清理。

裁剪测试与已知范围见 [裁剪验收](verification/canvas-crop.md)。视频截帧、裁剪、音画分离分别属于视频模块。

### 重绘的职责与状态（2026-10-24）

- `nodes/image/tools.ts` 注册 `image.repaint` 和 lazy workspace，图片选中按钮与菜单共用注册入口；视频没有重绘入口。节点组件只展示入口，不包含绘图和生成流程。
- `components/canvas/nodes/image/repaint/` 分为面板、模型参数控件与工作区编排；`hooks/use-image-repaint-controller.ts` 管理 Fabric 对象、画笔、蒙版历史与预览。绘图对象、指针、错误和表单草稿由局部 state/ref 持有，不写 Zustand，不触发画布保存。
- `lib/canvas/image/repaint/compose.ts` 处理全尺寸透明 PNG；`settings.ts` 处理公开图片模型、参数修订及重绘提示词；`operation.ts` 维护单次上传/节点/任务的稳定编号和阶段恢复，不依赖 React。
- 文档仍只通过 editor 命令改变，图片任务继续使用独立 images runtime。画布保存、图片任务与绘图历史没有合成一个 store。新节点提交是一次节点/连线历史；工具内撤销只改变蒙版。

### 重绘数据与执行流

1. 打开时固定原节点、原素材和页面 hydration。预览使用最长边不超过 640 的逻辑画布，拖动通过 ref/动画帧更新；确认时按原图尺寸生成带透明区域的 PNG。空蒙版或全透明结果拒绝提交。
2. `beforeOperation()` 提交既有编辑并核对租约，再调用 `POST /api/v1/image-assets/repaint`。Go 复用素材上传事务、原图身份/归属/lease/revision 校验，但重绘必须与原素材等宽高，并同时包含全透明与保留像素。重绘和裁剪共享账户请求编号空间、区分内容用途，不能串用回执。
3. 返回素材后创建新的图片节点和来源连线，保留原图。新节点的 `data.repaint` 只包含 `sourceAssetId`、`inputAssetId`；其中 input 是已合成的透明 PNG。新节点临时展示原图，并保存独立提示词、模型/参数草稿。服务端按归属验证并索引原图、输入和最终结果的素材引用。
4. 先保存新节点，再重新核对资格并提交图片任务。重绘执行使用持久化 inputAssetId 与原始提示词构建实际请求；前后端使用相同的透明区域提示词和比例后缀。来源连线用于表示来源，删除连线不改变已保存的重绘输入，也不退回普通文生图。普通图片生成路径保持不变。
5. 图片任务沿用现有 Go/River 事务、快照、轮询、归档及图片 runtime，当前每次生成一张。任务接受后保存绑定；结果到达由现有对账逻辑投影并保存，不覆盖后续输入、不重建已删除节点。Worker 不写节点 data。
6. 重试从上传、保存或提交失败阶段继续。同一未知结果请求沿用原编号与请求体；已接受任务不会因保存失败重发。409/423 交给保存控制器暂停写入。结果节点被删除/撤销、输入改变或页面资格变化时停止后续步骤，不偷偷再创建节点。
7. 撤销删除结果节点与连线，原图不变；已接受任务不会因此取消。重做恢复已有任务绑定与素材，不再次提交生成。尚未提交的蒙版随取消丢弃；已上传的素材沿用现有保留策略，GC 未在本次增加。

合同增加可选 `CanvasNodeData.repaint` 和重绘上传入口，OpenAPI 与生成 TypeScript 已同步。存储复用现有 `canvas_nodes.data JSONB`、素材引用索引及 migration 00009 的上传回执，无新表/列，无需新增 Goose 迁移。旧图片节点不带 repaint 时保持原行为。当前公开模型来自已有可生成图片接入，未虚构其他提供商的蒙版能力。

测试范围与实际浏览器结果见 [重绘验收](verification/canvas-repaint.md)。

### 重绘结果合成（2026-10-25）

新任务在接受事务内，从已锁定的画布读取重绘来源，校验两份素材归属和尺寸，并将原图 ID、透明参考 ID、算法版本和羽化像素数冻结到现有加密运行快照。客户端没有新增可覆盖的合成设置；River Args 仍只有 taskId。普通图片任务及没有合成快照的历史任务沿用原行为。

`internal/generation/repaint.go` 独立负责快照与结果合成。Worker 在 `saving` 阶段下载上游图片后调用该模块，完成后才写入原有素材归档和任务成功事务。不读取当前节点、不改变节点 data、不新增第二个任务或素材结果。失败沿用现有归档重试，不能再次提交计费生成。

合成以原图尺寸为准，上游输出尺寸不同时先缩放到原图；后台选择的分辨率仍用于上游请求。由原图与透明参考的 alpha 差还原实际擦除区域，蒙版外直接复制原图解码像素；边缘只向蒙版内侧羽化，不向外扩张。羽化为短边 0.5%，限制在 2–16 个原图像素，使用有界距离和 smoothstep；版本及数值随任务冻结。

保持原有创建节点、保存、撤销/重做及刷新恢复路径。旧结果不会被回写，新规则只用于更新后接受的重绘任务。复用既有加密快照列，不新增迁移；OpenAPI 说明与生成契约已同步。像素验证、性能和现有透明输入格式限制见 [合成验收](verification/canvas-repaint-composite.md)。

### 图片导入、消除与标注（2026-10-25）

- `use-canvas-image-upload` 负责页面内队列、文件选择和重试反馈；`image/upload/operation` 冻结文件、请求编号和插入阶段。上传、拖入、粘贴只把 File/坐标交给该模块。文件字节留在内存，不进入节点或 Zustand；刷新只恢复已上传并保存的节点，尚未完成的本地文件有离开保护，需要重新选择。
- `image.erase` 与 `image.annotation` 独立注册，工作区 lazy 加载。消除的配置在 `image/erase/settings`，复用重绘的蒙版引擎及已验证的任务提交过程，每个工作区拥有自己的 state/ref。标注使用独立 controller、Fabric 历史和全尺寸合成函数；不会写入消除/重绘状态，也不触发模型任务。
- 原 `image/crop/operation.ts` 提取为 `image/edit-operation.ts`，仅共享“上传结果、新图及来源边一次入历史、串行保存、固定请求重试”的机制；裁剪和标注各自决定如何导出以及调用哪个上传接口。消除走独立的生成过程，不套用普通素材上传。
- 新增 `POST /api/v1/image-assets/upload`（PNG/JPEG/WebP）和 `/annotation`（与来源等宽高 PNG）。Go 校验归属、文件实际解码、30 MiB/70MP/16384 尺寸上限、租约/代次/revision；标注还校验来源节点和素材。上传本身不创建节点。复用素材及账户回执事务，通过用途前缀避免导入/标注/裁剪/重绘串用回执；无需新增表或迁移。
- 上传成功后执行 `insertNode`；标注和消除通过 `insertNode(node, sourceId)` 同步创建来源连线。撤销只修改画布，不删除历史任务或素材；迟到响应不能重建已删除节点。消除继续使用服务端任务快照及蒙版外原图合成。
- 只有结果变更进入文档命令；绘制、工具选项和上传进度留在独立临时模块。无关节点对象保持引用稳定，未扩张全局工具 store。尚未对数百/数千节点进行本批专项性能压测。

API 合同与生成 TS 已同步，持久化仍是节点行/边行及素材 ID；测试和浏览器证据见 [第一批工具验收](verification/canvas-image-batch1.md)。

## 第二批：多选、排列、标题与图片预览

- `stores/canvas-session-store.ts` 保存 `selectedIds`；`selectedId` 仅在单选时派生，供单节点编辑器使用。选择状态不序列化、不加入撤销历史。所有改变经 `selectMany` 过滤失效 ID。
- `lib/canvas/selection.ts` 处理子图提取、ID 重映射、内部连线顺序和排列坐标，纯逻辑不依赖 React 或 Zustand。`clipboard.ts` 按注册的 node policy 校验外部粘贴，兼容旧单节点格式。
- 编辑器命令 `pasteGraph`、`duplicateMany`、`arrange`、`renameNode` 和已有 `removeNodes` 各提交一次历史；批量上限在插入前检查。复制共享授权素材引用，不复制运行任务或创建生成请求。
- `hooks/use-canvas-flow.ts` 保留拖动临时坐标，停止拖动后批量提交。Flow projection 缓存未变节点，内容/标题变更不改变整张 Flow 投影；多选只改变相关节点的 selected 状态。
- `components/canvas/selection-toolbar.tsx` 的弹层、`node-title.tsx` 的输入草稿、`hooks/use-image-preview.ts` 的视口/拖动都是本地状态。图片预览在 image workspaces 独立注册、延迟加载，允许只读查看，不接触生成或保存。
- 数据继续通过现有增量保存 controller 写入 `canvas_nodes` / `canvas_edges`；不增加保存接口、第二份文档或后台 schema。409/423、失败、归属和租约代次处理保持原合同。
- 撤销栈仍为当前会话历史，刷新恢复已保存文档，不跨刷新恢复撤销栈。

## 第三批：基础分组、分镜组与宫格切图（2026-10-25）

### 注册与职责

- 分组是组织工具，不是可添加的内容节点。`components/canvas/groups/basic`、`groups/grid` 分别维护容器渲染与组内工具；`groups/selection-tools.ts` 注册多选创建工具，`groups/registry.ts` 仅组合内部渲染注册。内容 `nodeRegistry` 只注册文本、图片、视频，`commands.add` 同时拒绝空分组/空分镜组创建。序列化策略位于 `lib/canvas/groups/policy.ts`、`storyboard/policy.ts`。基础分组命令在 `lib/canvas/groups/commands.ts`，分镜格位命令在 `lib/canvas/storyboard/commands.ts`，纯成员规则与布局分别在 `groups/membership.ts`、`storyboard/layout.ts`。
- 基础分组保存成员 ID 和颜色，框位置/尺寸沿用节点字段。成员保留各自的节点类型、输入、素材与任务；容器不参加生成依赖连线。分组移动通过一次命令提交容器和成员坐标，调整边框只调整容器，组内排列同时更新边框。
- 分镜组保存行列、画幅、格宽、序号开关和 nullable slots。1–5 行列、最多 25 格，图片仍是独立 image 节点。保存使用绝对坐标，不再维护第二套可写 parent-relative 坐标。格位交换/画幅变化由分镜命令重新布局；普通移动命令不能把成员从格内挪走，移出必须经过 detach 命令。
- 分镜格的“编辑图片”与双击入口复用该图片 definition 注册的 Editor/workspaces；提示词、参数、工具和执行反馈继续归图片模块。格子不复制图片生成实现，不把图片/视频合并。基础分组可含图片、视频、文本；分镜组只含图片，目前不支持嵌套或跨组共享同一成员。
- 基础分组/分镜转换以新容器 ID 的创建加旧容器删除一次提交，成员 ID、素材及内部连线保留，符合已有节点类型不可原地变更的保存合同。缩小分镜格数时将溢出成员移到组外；清空格位才删除相应节点和关联边。解散保留成员并恢复自然尺寸、间距。

### 状态、性能与历史

- 成员/格位/位置/尺寸属于 document；选择属于 session；图片任务属于原 image runtime。没有新增大而全的 store。菜单、改名草稿、分割线、切片选择、导出、上传进度和错误由各组件/hook/单次 operation 持有。
- Flow 投影只新增容器几何及成员格位标识，复用未变 Flow 对象；单图内容编辑不重建整图投影。节点按 ID 订阅，未打开的空格菜单不订阅全画布图片候选列表。绘制/分割线拖动不写 document。分组拖动中由 Flow 本地位置投影成员，结束再提交一次历史。
- 分组复制/粘贴与“另存副本”重映射成员 ID；删除容器扩展到成员，单删成员同步清理容器引用。既有撤销历史与素材归属不变。刷新恢复已保存文档与图片，历史栈仍只属于当前页面会话。

### 切图与正式保存

- `image.grid-split` 是独立注册的 lazy workspace。`use-grid-split-controller` 管理本地选择及分割线；`image/grid-split/geometry` 和 `export-images` 按原始像素边界输出 PNG；`operation` 处理稳定请求编号、逐片上传、原图/资格复核和一次性节点插入。
- 点击格子/全选、预设与自定义行列、拖动分割线和方向键调线沿用参考交互。仅选中的切片按阅读顺序连续填入新分镜组，其余格位留空；分镜默认 16:9。移动边界后的切片保留实际像素尺寸，分镜以 object-cover 按格位显示。
- 复用 `/image-assets/crop` 的所有者、来源、lease/revision、实际图片解码、上传回执与幂等合同；无需新增上传端点。每张切片单独归档，全部上传成功后才一次插入分镜组、图片节点及原图到切片的来源边。保存仍走原串行增量 batch，不新增第二份文档或直接写数据库。
- 部分上传失败不创建半个组；重试保留成功素材，对未知失败使用同一 requestId/字节。保存失败只重试保存，撤销/删除结果后不会重建。409/423 交回保存控制器暂停写入。关闭/来源替换/刷新/资格变化后迟到上传不能插入节点。未挂节点的已上传素材沿用既有保留策略，本批不实现 GC。
- 只创建素材及画布节点，不创建模型任务，不调用上游。撤销同时移除新组、新图片和来源边，重做复用原素材 ID。

### 服务端合同

OpenAPI 新增 `CanvasGroupData`、`CanvasStoryboardData` 和 `group`/`storyboard` 类型，生成 TS 同步。Goose `00013_canvas_groups.sql` 仅扩展现有节点 type check；成员仍在 `canvas_nodes.data JSONB`，没有新表或第二份可写整图。Down 不删除容器数据，已有容器时需先处理兼容性才能收窄约束。

`internal/canvas/groups.go` 在原画布锁/事务内校验类型、字段范围、成员存在与归属、重复成员、禁止嵌套和分镜只接图片；容器不允许素材、生成配置和任务绑定，不允许连线。原画布所有者、revision、租约代次、原子回滚和请求回执继续生效。详细证据见 [第三批验收](verification/canvas-batch3.md)。

## 分组工具定位修正（2026-10-25）

以 LibTV 的实际操作为参照：从图片工具进入宫格模式，在原图上选择格子后点击“创建分镜组”；从多选工具组织已有内容。没有“添加分组节点”入口。

- `group` / `storyboard` 仍是现有保存合同中的内部布局容器记录和 React Flow 渲染类型；它们不参加模型输入/输出，不作为内容节点注册。维持一节点一行的既有存储与兼容读取，不为了菜单分类新增第二份可写分组文档。
- 多选创建普通组或分镜组通过独立工具注册执行；分镜组在同一次文档命令内创建和布局，单次撤销即可完整恢复原坐标和成员关系。
- 宫格工作区使用 ViewportPortal 在源图坐标中覆盖选择层，NodeToolbar 显示浮动操作栏；取消全屏 Dialog。支持单格切换、Shift 矩形连续选择、全选、行列设置、拖动及方向键调整分割线。原图始终保留。
- 临时格线、选择、Shift 起点、上传状态归工具自身 React state/ref；仅工作区宿主传递当前工具标识，用于隐藏被编辑图片的常规工具条与参数编辑器。格线变化不会触发画布文档写入。几何订阅只读取当前图片的位置和尺寸，工具关闭即卸载。
- 上传幂等、全部切片成功后一次插入、增量保存、失败重试和撤销沿用第三批 operation；没有重写保存协议或引入模型生成。
- 运行证据：[分组工具验收](verification/canvas-group-tools.md)。
