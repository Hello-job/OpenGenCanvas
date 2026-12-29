# Canvas P0 / P1 文件、状态、命令与验收计划

当前实现的节点/工具/配置/状态归属及新增方式见 [节点扩展边界](canvas-extension-boundaries.md)。

日期：2026-10-23。状态：P0/P1 已实施，实际文件、边界、测试与性能对照见 [实施与验收记录](verification/canvas-p0-p1.md)。下文保留改造前的详细计划和验收要求；建议文件名不要求机械对应，实际实现以验收记录及源码为准。

节点/工具的接口字段、注册示例、目录结构、状态协作，以及图片裁剪和蒙版重绘流程见 [注册与状态协作设计](canvas-registration-state-design.md)。两个工具的结果位置只是示例假设，尚未确定为产品默认。

## 1. 已确认决策与本轮范围

用户已确认：

1. 分组初版只执行组内节点；组外输入读取并冻结已有结果，不自动运行组外上游。
2. 失败阻塞其依赖分支，独立分支继续；区分“原快照继续”和“根据当前画布新建运行”。
3. 导演台、分层、视频剪辑等复杂编辑器支持远端草稿恢复；草稿修订和应用到节点的正式修订分开。

这些决定进入长期合同，在 P0 记录，在 P4/P5 实现。P1 不顺带建设服务端分组执行或远端编辑文档。

**P0 的产出是可执行的改造依据；P1 的产出是保留现有功能的清晰前端结构。**

P1 保持：text/image/video、现有 schemaVersion、现有端口编码、现有 HTTP/IndexedDB 协议、Go/PostgreSQL/River 执行机制。多端口、节点专属 data、分组存储和任务/素材通用化留给 P2/P4。

按用户本轮纠正，P1 不再以一个总 store 为目标。文档与历史保留必要的原子边界，编辑会话按共享范围独立组织，服务端数据交给 Query，组件/工具临时状态就近管理。Zustand 只用于需要跨组件订阅的客户端状态；不规定所有状态都必须使用它。现有数组文档与保存协议不因此改版，保存控制器继续负责保存、租约和恢复。

P1 同时落实现有节点视图与工具入口的代码内独立注册；P2 扩展节点数据契约和真实多端口，P3 接入新工具工作区。自由注册不等于可以跳过服务端数据校验，或任意运行外部插件代码。

## 2. P0：逐项交付

| 项目 | 要完成的工作 | 可检查的产物 | 完成条件 |
| --- | --- | --- | --- |
| P0.1 功能与状态盘点 | 列出现有节点、菜单、快捷键、参数、图片执行和恢复行为；长期功能逐项归类 | 功能矩阵：已实现 / 仅入口 / 未实现 / 对应后续阶段 | 不把视频节点外观、禁用上传入口当作视频生成或上传已完成 |
| P0.2 调用与状态地图 | 从页面一路追到 store、保存、任务查询，标出每个写入方 | 本文第 3–7 节核对后冻结为 P1 清单 | 每个状态有唯一写入责任；所有现有 action 有迁移去向 |
| P0.3 行为基线 | 正式路由走一遍编辑、输入、拖线、菜单、撤销、保存、生成记录 | 带场景 ID 的步骤、截图/录屏及实际结果 | 区分应保留行为与已有缺口；缺口不作为重构的正确基线 |
| P0.4 自动化基线 | 运行已有前端测试/检查和涉及保存、生成的数据库集成测试 | 命令、环境、通过/失败/跳过记录 | 跳过数据库测试不能写成数据库通过 |
| P0.5 性能基线 | 记录输入、拖动、任务轮询、React 提交次数、草稿写入和网络批次 | 固定设备、构建、数据集、采样步骤与 trace | 能用相同条件比较 P1，暂不声称已达到目标帧率 |
| P0.6 P1 变更清单 | 将拆分、状态、命令、危险交错场景映射到验收 ID | 本文第 8–11 节 | 每个改造批次都有退出条件，不一次全改 |

P0 文档主体使用本文和整体方案；实际执行时增加一份 `docs/verification/canvas-p0-p1.md` 存证，原始 trace/临时输出放 `.runtime`。不创建没有数据的“验证已通过”文档。运行基线与改造前后对照现已采集，见实施与验收记录。

逐工具结果默认、多结果给下游的选择规则和远端草稿保留周期仍需后续细化。这些不会阻止 P1 整理现有代码，也不能在 P1 偷偷设置统一默认值。

## 3. 改造前调用链与保留点

```text
CanvasWorkspace
  ├─ createCanvasStore：每画布实例，开始时不可写
  ├─ useCanvasPersistence → CanvasSaveController
  │    ├─ 租约 / load / 恢复 / beforeGenerate
  │    └─ serializeCanvas → canvasDiff → 正式 API / IndexedDB
  ├─ published-models Query → setCatalog
  ├─ useImageGeneration
  │    ├─ beforeGenerate → 图片任务 POST
  │    └─ 批量查询 → acceptTask / receiveTasks
  └─ Store / Persistence / Generation / ReactFlow Providers
       └─ CanvasEditor → 节点、参数编辑器、菜单、工具栏、历史
```

当前最重要的事实：

- `CanvasEditor` 整体订阅 store；`ModelControls` 同样整体订阅，用来计算 imageInput。不能只优化第一处。
- `CanvasNodeView` 已对 writable、task、submission 等采用 selector；应保留这些做法，并修正上游传入对象稳定性。
- `CanvasSaveController` 目前比较 nodes、edges、name、viewport 的引用来识别文档变化。任务进度本身不必触发保存；当前拖动每次 position change 会调用 move，仍进入文档变化链路。
- `receiveTasks` 同时做任务乱序保护和节点结果写入；`undo/redo` 又调用 receiveTasks 恢复最新结果。拆分时必须保留“撤销输入不回退最新任务结果”的语义。
- 历史保留 100 个文档结构引用，并非每次深拷贝全图；P1 不直接换成通用 patch/inverse-patch 引擎。
- `CanvasWorkspace` 的模型 Query 目前把响应投影到 store。P1 移除这份长期镜像，目录由 Query 统一维护；命令执行时取得所需能力快照，页面不再写 HTTP 查询细节。

## 4. 文件拆分清单

下面路径均相对 `apps/web/src/`。新增文件仅在对应批次迁移真实实现时创建，不建空目录或转发 barrel。

### 4.1 store 与纯逻辑

| 现有文件 | 保留 | 拆出/调整 | 建议目标 |
| --- | --- | --- | --- |
| `stores/canvas-store.ts` | 每画布文档实例、文档与历史原子 set | 移走会话、目录、任务、提交状态；提取命令/历史/剪贴板规则 | 收敛为 `stores/canvas-document-store.ts`，迁移后删除旧文件；不保留两个文档 store |
| 同上：add/edit/move/setModel/setParameter/connect/remove/paste | 当前操作的用户语义 | 纯文档变更计算、受影响实体结果 | 新 `lib/canvas/commands.ts` |
| 同上：pending/past/future/beginHistory/endHistory/undo/redo | 100 步上限、结构共享、组合操作一次撤销 | 按编辑对象分组、开始/结束/切换规则、历史恢复计算 | 新 `lib/canvas/history.ts` |
| 同上：receiveTasks/acceptTask 中的状态规则 | updatedAt、状态等级和进度乱序保护 | mergeTaskUpdates、结果候选与应用条件 | 新 `lib/canvas/task-state.ts`；不包含 HTTP |
| 同上：parseClipboardNode | 大小限制、结构过滤、模型参数保留/冲突、素材 URL 重建 | 剪贴板编解码纯函数 | 新 `lib/canvas/clipboard.ts` |
| `lib/canvas/document.ts` | 当前节点/边结构、canConnect 规则 | P1 只调整被命令调用的位置 | 不在此阶段改 NodeKind、schemaVersion 或边字段 |
| `lib/canvas/models.ts` | selectModel、modelIssues、validValue、previewSize | 调用方改为命令或局部 selector | 不重写有效默认值、模型修订及草稿规则 |
| `lib/canvas/generation.ts` | imageInput、任务文案、活动状态判断 | 复用到局部输入预检 | 保持当前文本顺序、4 张图片限制及真实执行范围 |
| `lib/canvas/persistence.ts` | serialize/diff/ack/restore/copy 的协议语义 | 仅必要类型与调用适配 | 不在 P1 替换整图 diff，也不修成多端口协议 |
| `lib/canvas/save-controller.ts` | 现有保存状态机和错误分类 | 通过明确的快照读取、文档变更订阅、hydrate 与访问状态接口接入 | 不把多个 store 合成可写总 store；不改变 requestId/revision/租约规则 |

`commands.ts` 初期可按有限联合类型和函数实现，不创建每条命令一个类。`history.ts` 管历史结构，`task-state.ts` 提供任务缓存合并与结果判断纯规则，两者不能互相调用。新增轻量 `lib/canvas/editor-session.ts` 装配文档、访问及执行接口，协调命令提交/undo 后的结果应用；它不镜像各模块全部状态，也不承担菜单或业务工具实现。

### 4.2 编辑器与 UI

| 现有文件 | 保留 | 拆出/调整 | 建议目标 |
| --- | --- | --- | --- |
| `components/canvas/canvas-editor.tsx` | 编辑器根容器、ReactFlow 装配、背景/视口配置、必要 provider | 菜单生命周期、快捷键、剪贴板、Flow 事件与投影、工具栏 JSX | 下列 hook / UI 文件；不把全部代码原封不动搬到一个超大 hook |
| 同上：nodes/edges useMemo 与 Flow 回调 | 原节点/连线外观和交互 | 稳定投影与拖动预览 | 新 `lib/canvas/flow-projection.ts` + `hooks/use-canvas-flow.ts` |
| 同上：menu、悬停延时、焦点恢复、pendingPath | 空白/节点/边/添加上下文、240ms 离开逻辑 | 菜单控制及连接后的添加位置 | 新 `hooks/use-canvas-menu.ts` |
| 同上：onKeyDown | Mac/Ctrl 快捷键、输入控件/IME 排除、Escape 取消连线 | 键盘到动作映射 | 新 `hooks/use-canvas-shortcuts.ts` |
| 同上：copy/paste、clipboard ref | 系统剪贴板失败时的页内回退、纯文本粘贴 | 浏览器副作用与命令衔接 | 新 `hooks/use-canvas-clipboard.ts`，复用纯解析器 |
| 同上：底部工具栏 | 当前按钮、导航模式、生成记录 | 独立订阅 canUndo/canRedo/writable | 新 `components/canvas/canvas-toolbar.tsx` |
| 同上：菜单内容分支 | 当前项、禁用项与下载操作 | 按上下文展示动作，不实现节点修改 | 新 `components/canvas/canvas-context-actions.tsx` |
| `components/canvas/context-menu.tsx` | 已有定位、键盘、焦点和菜单基础交互 | 继续复用 | 不再手写一套菜单 primitives |
| `components/canvas/canvas-node.tsx` | 共享节点壳、连接点、TiltCard | 内容和选中编辑器按视图注册定义组合；使用正确的显示坐标 | `components/canvas/nodes/` 下按实际类型放独立内容组件；图片/视频必须有独立业务组件和编辑器；仅复用节点壳、输入及参数控件 |
| `components/canvas/model-controls.tsx` | 面板编排与当前行为 | 去掉整 store 订阅；提取参数控件内部实现 | 新 `components/canvas/parameter-control.tsx`；模型搜索小组件暂留原文件 |
| 同上：imageInput 预检 | 当前阻止生成的原因 | 只跟踪当前节点与上游输入 | 新 `hooks/use-canvas-node-input.ts` |
| `components/canvas/prompt-editor-frame.tsx` / `prompt-input.tsx` | 就近编辑/展开弹层的公共容器和输入控件 | 编辑命令、历史 owner token、局部节点引用 | 不另存一份提示词草稿，不改变实时输入保存 |
| `components/canvas/generation-history.tsx` | 最近 50 条展示、下载、放入画布 | 调用明确的 restore-task 命令 | 恢复历史任务不重新生成，不复制运行中的提交状态 |
| `components/canvas/context.ts` | Provider 类型与必需上下文 | 只暴露所需接口，保持引用稳定 | 不做包含所有 onXxx 的万能上下文 |
| `components/canvas/node-types.ts` | FlowNode 类型 | 图标/标签/组件迁入视图定义，统一构造稳定 nodeTypes | 新 `components/canvas/nodes/registry.ts`，P1 注册现有类型；专属数据/端口契约留 P2 |

`flow-edge.tsx`、`navigation-tool.tsx`、`save-controls.tsx` 默认保持实现，只替换必要的状态/动作读取。节点没有重复复杂壳之前，不提前增加多层 NodeShell/Renderer/PluginHost。

### 4.3 页面、查询和基础设施

| 文件 | P1 动作 |
| --- | --- |
| `pages/canvas/canvas-page.tsx` | 保留生命周期与 Provider 装配、初始不可写、hydration 重建 Flow 的语义；抽出目录查询细节 |
| 新 `hooks/use-model-catalog.ts` | 维护公开目录 Query 的现有刷新/错误策略，单向提供只读目录；不自动改节点参数 |
| 新 `services/api/models.ts` | 放公开目录 HTTP 请求；与已有 model-admin.ts 分开。这是把已有请求放回既定目录，不新增业务服务层 |
| `hooks/use-image-generation.ts` | 保留查询节奏、按缺失 ID 补查、防重复提交、beforeGenerate 和同 requestId 恢复；调用拆分后的任务入口 |
| `hooks/use-canvas-persistence.ts` | 保留路由离开、pagehide/pageshow、可见性、续租与保存回调 |
| `services/api/canvases.ts`、`image-generation.ts`、`services/canvas-drafts.ts` | 合同与存储格式不改；仅受影响的类型引用可调整 |
| routes、OpenAPI、生成类型、Go、Goose、供应商适配、管理员配置 | P1 不改。发现独立缺陷单独记录，不能以重构名义混入 |

拆分目标是减少变化扩散，不规定每个文件必须低于多少行。某个提取只剩无意义转发时应合回，而不是为了满足清单保留它。

新增 `components/canvas/tools/registry.ts` 组合工具入口/工作区定义，业务规则放 `lib/canvas/tools/` 下实际工具模块。跨组件共享的选择和导航模式可用独立 `stores/canvas-session-store.ts`；如果局部 hook/Context 已足够，不为了命名对称创建该 store。工具的私有草稿放其自己的组件/hook；复杂工作区需要细粒度订阅时创建工作区实例 store，关闭时销毁，不注册到全局大 store。

## 5. 状态具体怎么划分

### 5.1 按所有权选择状态容器

| 状态 | 建议承载位置 | 唯一写入入口及约束 |
| --- | --- | --- |
| nodes、edges、name、已提交 viewport | 每画布 document store（Zustand） | 编辑命令、受约束结果应用、controller hydrate；只含需保存的正式编辑内容 |
| past、future、当前输入历史组 | 文档 store 内的 history 模块 | 与文档变化原子更新；不因“拆 store”把历史与文档拆成易失配的两份 |
| selectedId、selectedEdges、navigationTool | 独立会话 hook/Context，需细粒度共享订阅时用小型 session store | 会话动作；不进保存/历史；导航偏好沿用当前持久化方式 |
| catalog、加载/错误状态 | TanStack Query | 公开目录查询；删除 setCatalog 的常驻 Zustand 镜像，不放静态兜底 |
| tasks、运行状态及任务历史 | TanStack Query 缓存与 selector | 批量查询/提交响应合并到同一缓存规则；乱序保护在此执行；不复制到文档 store |
| nodeTasks 等当前执行绑定 | 执行会话模块的元数据 | 由服务端 load/接受响应校准；不进撤销，不由轮询推回旧绑定 |
| submissions、requestId/请求体、请求中集合 | useImageGeneration/执行会话的 reducer、ref 或小型订阅容器 | 必须覆盖重试和多个按钮的共同生命周期；不能因组件卸载丢掉仍需恢复的请求身份 |
| writable、租约、保存状态、加载代次 | persistence controller + 已有 hook/只读 Context | controller 唯一写入；UI 和命令执行器读当前资格，服务端最终校验 |
| 菜单、搜索、弹层、悬停、临时数值输入 | 对应组件 useState/useReducer | 就近维护；无需全局订阅 |
| pointer、定时器、DOM 引用 | useRef | 不作为响应式业务状态 |
| measurements、拖动预览、当前相机 | React Flow 与交互 hook | 不在 Zustand 再复制整份 Flow 内部状态 |
| 工具草稿 | 工具私有 reducer；复杂工作区可用实例 store | 生命周期与工具绑定；应用时才通过命令/执行接口修改外部数据 |

P1 迁移可以逐个字段替换消费者，但最终不能用双向 effect 维持 Query、文档 store 和会话 store 的重复可写状态。Query key 按账户/画布/任务范围隔离；历史列表和节点读取相同任务合并规则，不各自接受相反终态。节点只订阅缓存，不为每个节点新增轮询。

nodeTasks 是最新任务的消费绑定：任务接受响应/服务端 load 才能推进，旧轮询不能改绑定。复制/粘贴新节点不继承该绑定。读取历史结果时应有显式来源关联，不能伪装成新生成请求。

跨模块一致性由明确动作保证：命令先提交文档与历史，再清理无效选择；hydrate 期间禁止写入，重建绑定/会话后发布完成代次；任务接受先更新有效绑定，再协调结果。保存只订阅文档，不订阅会话、查询进度或工具草稿。需要组合快照时同步读取必要字段，不再造一个聚合总 store。

### 5.2 留在局部 hook 的状态

- 菜单位置、hover 延时、搜索词、参数弹层开关、提示信息属于对应组件/hook。
- pointer、connectStart、connectionCanceled、DOM refs、计时器属于交互控制，不塞入节点 data。
- measurements、拖动预览、当前相机位置归 Flow 交互控制所有；正式文档 position/viewport 保存完成操作后的值。
- selectedEdges 当前在编辑器局部，改为与 selectedId 同一会话选择模型，避免节点菜单、删除快捷键和边高亮各自维护不同选择。
- 数值框允许暂存空串/非法中间态，合法值才发参数命令；失焦恢复行为沿用当前实现。

P1 暂不引入完整可写 nodesById + nodes 两套状态。必要缓存只保存对现有不可变节点的索引，可由文档重建；一律经命令更新原数组，不能绕过保存订阅写缓存。

### 5.3 订阅规则

用户已确认单节点更新不得刷新全画布。节点通过稳定 ID 读取自身所需字段；更新时只替换目标节点及确需变更的对象，其他节点/边保持引用。选择、任务进度和弹层状态不应作为全体节点共享的变化 props。

- CanvasEditor 分别读取文档投影、必要会话状态和访问资格，不订阅整个状态集合。
- 工具栏只订阅历史是否可用、导航模式、writable。
- 节点只订阅自身任务、提交和必要目录信息；数据对象来自稳定投影，未变节点保持引用。
- ModelControls 只依赖自身节点、所选模型及该节点实际输入；无关节点的任务进度不能重算 imageInput。
- `use-canvas-node-input` 先按 nodes/edges/catalog 引用缓存，任务/选择变化直接复用；文档变化后只在相关节点、入边顺序、素材或模型修订改变时发布新预检值。P1 允许查找扫描，不声称已完成 P2 图索引优化。
- 页面级 Context 的 value 使用稳定接口；任务轮询不重建所有动作函数，错误文本变化只通知真实消费者。

## 6. 命令如何划分

### 6.0 节点与工具独立注册

节点视图定义登记稳定 type、标签/图标、内容组件、可选预览、选中编辑器与懒加载工作区。共享节点壳处理选择和连接点；各节点只实现内容。P1 将现有三类节点接入该入口，P2 再扩展对应的数据/端口契约。

工具定义独立登记 id、入口位置、适用能力/节点条件、可用性及不可用原因、动作或工作区加载器。节点可以贡献推荐 tool IDs，但不 import 工具内部实现；工具也不依赖节点组件内部 state。一个裁剪工具可用于多个有图片输出的节点，同一节点可组合多个工具。

应用装配处通过 `createNodeRegistry(definitions)` / `createToolRegistry(definitions)` 组合定义。启动时检查重复 ID 和缺失引用，注册后维持稳定引用；不要在组件 render/useEffect 中反复修改全局注册表。采用构建时可见的静态模块和 lazy import，不增加远程任意代码执行机制。

节点/工具只取得窄接口，例如读取目标数据、执行文档命令、读取能力、提交受控执行；不能获得任意 setState 修改整个画布的权限。新增同类工具应主要增加工具模块与装配注册项，不继续修改中央编辑器 switch 或巨型回调类型。新持久化类型/服务端操作仍要增加契约、校验和执行支持。

P1 先用已有节点与下载/复制等实际动作验证注册发现、可用性与派发；裁剪/重绘的完整工作区仍在 P3。一次性局部按钮不为“可注册”强制变成平台工具。验收需证明替换/新增一个视图定义与工具定义不要求修改中央 JSX，并检查重复注册、缺失定义及不可用工具的处理。

### 6.1 文档命令

| 命令建议名 | 从现有哪里迁移 | 原子范围与历史语义 |
| --- | --- | --- |
| create-node | add | 创建节点；可附带上游/下游连接；一个撤销步骤 |
| edit-node-text | edit | 文本或提示词合法更新；同字段输入分组；每次有效输入立即进入文档/本地恢复 |
| move-nodes | move | 接收最终位置；一次拖动提交一次；不按 pointermove 写文档 |
| select-model | setModel | 使用现有 selectModel 保留参数与模型草稿；一次撤销 |
| set-parameter | setParameter | validValue 验证；离散选择一次，连续输入按同字段分组 |
| connect-nodes | connect | 复用 canConnect；当前顺序规则不变 |
| delete-selection | removeNodes/removeEdges | 节点与关联边、显式选中边一次处理；取消失效选择；一次撤销 |
| paste-node / duplicate-node | paste/duplicate | 新 ID、独立 editable data、素材复用、无活动任务绑定；当前不复制关联边 |
| restore-task-node | restoreTask | 将历史记录放入新节点；一个文档操作，不重新提交生成 |
| rename-canvas | setName | 延续当前名称裁剪与保存行为；不突然增加标题撤销体验 |
| commit-viewport | setViewport | onMoveEnd 后保存；不进入文档撤销 |

P1 不增加多选复制、自动布局、分组运行、所有工具统一 apply 等新功能。move-nodes 可以接受多个最终位置，是否允许多选仍按当前正式交互能力，不因内部接口支持就扩大 UI 范围。

### 6.2 命令接口草案

概念接口为 `execute(command) -> applied | noop | rejected`。纯规则使用 `reduceCanvasCommand(document, command, context)`，返回新文档、受影响 nodeIds/edgeIds、变化字段及必要选择效果。

- reducer 不访问 Zustand、React、DOM、HTTP 或供应商；只读取调用方提供的目录等规则输入。
- 新节点/边 ID 在执行入口生成并传入，便于重做和确定性测试；redo 复用原 ID，不重复生成。
- 命令执行器在执行时读取最新文档与 controller 访问资格，核对目标及前置条件，再原子提交文档与历史变化。不能使用弹层打开时的旧状态闭包覆盖新输入。
- 无变化返回 noop，保持对象引用，不增加历史、不触发保存。
- 失败返回明确原因；UI 决定适当反馈。不能因按钮隐藏就省掉命令层只读检查。
- changedIds 先用于投影与验证，不在 P1 改为仅靠 dirty IDs 保存；canvasDiff 继续是保存真值。
- 历史策略由命令定义/内部系统入口决定，组件不能传任意 `skipHistory` 绕开规则。

迁移过程中旧 add/edit 等可临时委托 execute，便于逐个换调用方；阶段结束删除没有调用方的兼容 action，不保留两套独立实现。

### 6.3 不能混进文档命令的操作

| 操作 | 归属 |
| --- | --- |
| select、切导航工具、hover、菜单、焦点、测量、拖动预览 | 会话/Flow 动作，不写文档 |
| 系统剪贴板、下载、坐标转换 | hook/UI 副作用，之后可调用文档命令 |
| submit-image、刷新任务查询 | useImageGeneration 执行入口，先 beforeGenerate |
| merge tasks、接受任务绑定 | 任务系统入口，无文档历史 |
| 加载服务器版本、租约变化 | controller 系统入口，不能伪装成用户命令或新建撤销项 |
| 撤销/重做 | history 入口，由编辑会话协调结果投影后一次提交文档；不取消任务 |

## 7. 必须写清楚的交错语义

### 7.1 拖动与输入不是同一种提交策略

拖动：开始记录涉及节点及开始位置 → Flow 本地预览坐标 → 结束提交 move-nodes → 一个历史步骤 → 原保存控制器自动保存。未移动则 noop。节点、边、连接命中、TiltCard 与菜单定位都必须使用显示坐标，不能一部分用预览位置、一部分仍用旧 document.position。

尺寸测量只是 Flow 测量，不应触发修改节点的命令。未来用户主动调整尺寸另有明确命令；P1 不将测量误判为用户 resize。

建议的异常收尾：pointercancel/窗口失焦时，若仍可写且有有效最终坐标，结束本次手势并提交一次；租约失效、节点删除或 hydration 时撤回尚未提交的预览，不向服务器补写。P1 不承诺恢复未完成拖动；已提交文本/参数/文档继续按既有恢复机制保留。Escape 先保留现有取消连接与关闭菜单语义，不顺带改变所有手势行为。

文本/提示词：每次输入仍立刻改内存文档并进入本地恢复链路，历史可以按焦点编辑会话合并。不能以减少撤销步数为由只在 blur 才保存。中文组合输入不能触发画布快捷键。

参数：离散选择一次提交；连续滑块和数值输入按同字段历史分组，保持现有合法值写入与非法中间态回退。拖动节点的“结束才写文档”不机械套用到参数输入。

### 7.2 历史分组

保留结构共享快照与 100 步上限，增加分组 owner（例如 nodeId + field）和 token：

- 同字段连续编辑合并；切换字段、节点、执行创建/删除/模型切换等离散命令时结束前一组。
- end(token) 只结束对应组；展开/收起编辑器产生的迟到 blur 不能关闭后来打开的编辑组。
- 无实际变化不推入历史；undo/redo 先结束当前组。
- 系统任务更新不加入用户历史，也不能清空 redo；用户新编辑才清空 redo。
- 快照可能含旧 result 字段，因此 undo/redo 在一次 store 更新内按当前有效任务绑定重新投影结果。禁止继续通过“undo 调 receiveTasks，receiveTasks 又改文档”的隐含循环实现。
- P1 不引入通用逆补丁引擎；未来显式多结果选择和工具结果撤销在 P3 按新合同扩展，不提前改变现有单结果行为。

### 7.3 receiveTasks 拆成两步

**合并任务事实**：沿用时间戳、终态等级及进度保护；相同内容保留原 task 对象，返回 changedTaskIds。合并写入 Query 任务缓存，不扫图、不创建节点、不改提示词，不再向 Zustand 镜像完整任务列表。

**协调结果应用**：仅对变更任务关联的节点计算候选。节点存在、绑定仍为该任务、结果成功且尚未应用，才进入系统 apply-task-result 入口；读取最新节点，只改 result，不回写历史任务的 prompt/model/parameters。

关联关系从当前 nodeTasks 派生 taskId → nodeIds 索引，不能只使用 task.nodeId：历史记录“放入画布”可能创建新节点，同一任务也可能被多个节点引用。索引随绑定/load/删除更新，是可重建缓存，不能成为第二份可写绑定。

- 可编辑时：结果通过受约束的文档更新入口应用，触发普通自动保存，不增加用户撤销步数。
- 只读时：允许显示符合绑定的任务结果，但由派生 view 提供；不写节点 data、不制造待保存状态。显示尺寸也从 view 派生，不能让 previewSize 间接改变序列化结果。
- 恢复编辑资格时：先完成 controller 的服务器加载/恢复，再对当前节点和任务绑定核对后应用。不能凭旧缓存直接补写。
- 删除后收到结果：只更新历史，不创建节点；用户 undo 恢复节点后才可按当前绑定重新显示结果。
- 复制/粘贴节点：复制选中的已有素材，不复制活动任务绑定；源节点后续完成不覆盖副本。
- hydrate 或切换画布：清理该页面旧 submissions 与临时预览，重新校准任务绑定；迟到回调要校验画布实例/加载代次，不污染新文档。

当前 receiveTasks 未在结果写入处检查 writable。P1 应将上述只读行为作为符合现有权限合同的修正验收，不把旧实现机械照搬；此处是静态观察，尚未宣称已复现浏览器故障。

### 7.4 提交生成与保存

保留 beforeGenerate 的续租 → flush → 返回 revision/编辑凭据流程；保持同 requestId + 同请求体恢复未知创建响应。保存是幂等请求，不能推导出外部计费 POST 可自动重发。

P1 需验证“flush 等待期间继续输入”的边界：执行输入必须对应确认的 revision。如果取得 scope 后输入又变化，应先重新确认最新修改或明确拒绝冲突，不能把新提示词拼进旧 revision 并假定服务端会执行。服务端现有快照比对仍保留。

目录刷新、节点挂载、任务查询、结果应用和恢复草稿都不能调用 submit。P1 不改变后端冻结输入、配置加密、River 同事务或 Worker 不写 node data 的规则。

## 8. P1 实施顺序与每批退出条件

| 批次 | 实施内容 | 必须先通过的退出条件 |
| --- | --- | --- |
| P1-A 纯逻辑提取 | clipboard、commands；旧 action 临时委托；原 UI 保留 | 现有 document/models/generation/persistence 测试语义保持；纯逻辑无浏览器/请求依赖 |
| P1-B 状态所有权与任务协调 | 文档/历史保留原子性；目录/任务迁 Query；会话/临时状态迁合适容器；系统结果应用 | 无重复可写状态；输入中结果到达、撤销后最新结果、旧任务晚到、只读结果、删除/恢复均正确 |
| P1-C 订阅与投影 | 局部 selector、Flow 对象复用、ModelControls 输入预检 | 任务进度不触发文档保存；未变化节点组件不因全局状态提交渲染；预检仍能响应真实上游变化 |
| P1-D 手势提交边界 | 拖动预览、最终位置命令、坐标统一、异常收尾 | 拖动一次一个历史；暂停超过原防抖也不保存中间坐标；结束保存最终位置；连线命中与节点画面一致 |
| P1-E UI 与注册组合 | 菜单/快捷键/剪贴板 hook、工具栏、参数控件、节点视图/工具独立注册 | 现有功能通过定义组合；不修改中央 JSX 即可替换定义；焦点/触屏/键盘行为保持 |
| P1-F 全链路验收 | 数据库、正式浏览器、恢复、性能复测，清理兼容 action | 下方验收表完成；没有未解释回归；本阶段范围没有扩散到 P2/P4 |

每批保留可运行版本。P1-A 不提前替换保存协议，P1-D 不同时改节点 schema。出现问题可回退该批前端改动，不依赖数据库回滚。

## 9. 验收矩阵

### 9.1 纯规则与 store 测试

复用现有测试，不因移动文件删除行为断言。新增测试针对实际风险，不为每个提取文件添加镜像实现测试。

| ID | 场景与预期 | 现有覆盖 / 补充位置 |
| --- | --- | --- |
| C01 | 创建并连接只撤销一次；redo 使用原 ID；无效连接/只读拒绝 | document.test.ts；新增 commands 测试仅补缺口 |
| C02 | 删除节点清理关联边，撤销完整恢复；其他画布实例不受影响 | document.test.ts |
| C03 | 副本数据隔离、无关联边/任务；剪贴板过滤嵌套恶意值并重建素材 URL | document/models/generation.test.ts，解析用例迁到 clipboard.test.ts |
| C04 | 相同值命令是 noop；nodes/edges 引用不变，历史和保存次数不增加 | commands/store 测试补充 |
| H01 | 同字段输入一组；跨字段分组；过期 blur token 不结束新组；空组无历史 | history.test.ts + store 场景 |
| H02 | 任务结果在输入中到达，undo/redo 只改变用户编辑，结果仍为当前任务 | generation.test.ts 扩展；history/task-state 组合测试 |
| T01 | 旧响应不回退终态；旧任务不覆盖新绑定；相同任务响应保持引用 | generation.test.ts + task-state.test.ts |
| T02 | 只读收到成功结果仅影响 view，不改序列化文档、不触发 save/draft | store + persistence/save-controller 联合测试 |
| T03 | 删除后结果不建节点；用户 undo 恢复后可显示；副本不跟随后续任务 | generation.test.ts 扩展 |
| T04 | hydrate/切画布后迟到响应不污染新实例，旧 submission 不残留 | 生命周期测试补充 |
| M01 | 模型切换保留不兼容值及独立草稿；目录失败/撤回不使用静态模型 | models.test.ts 保留 |
| M02 | 输入预检响应上游文字、素材、连线顺序、目录修订；无关进度不重算 | node-input selector 测试 |
| F01 | 未变化 FlowNode/FlowEdge 对象引用稳定；选择只改变相关对象 | flow-projection.test.ts |
| F03 | 分别更新单节点文字、参数、位置、任务进度与结果；无关业务节点无额外渲染/挂载，焦点、输入、媒体状态和视口不重置；实际依赖节点允许更新 | 稳定引用测试 + 正式浏览器 React Profiler/挂载计数；预热后测量，排除开发模式初始化重复调用 |
| F02 | 拖动预览不改正式文档；结束一次提交；取消/失权/删除清理预览 | Flow 控制逻辑测试 + 浏览器 |
| R01 | 现有节点通过视图定义组合；工具按能力注册；重复 ID/缺失定义显式报错 | registry 测试 + 实际装配 |
| R02 | 关闭工具释放私有状态；一个节点/工具状态变化不影响其他实例；缓存不跨账户泄漏 | 生命周期测试 + 浏览器 |

### 9.2 保存与真实数据库

| ID | 场景 | 预期 |
| --- | --- | --- |
| S01 | 保存请求在途继续输入 | 旧响应只确认旧批次，新输入保留并进入下一批 |
| S02 | 服务端写成功但响应丢失 | 原 requestId/请求体重放；确认后再提交新编辑 |
| S03 | 未确认写入后 undo 回原文档 | 仍先核对/完成在途请求，再保存撤销，不能误判无事可做 |
| S04 | 400、409、423 | 400 修正后新批次；409/423 停止写入且保留草稿，不自动覆盖 |
| S05 | 刷新、复制标签、接管 | 新页面身份；先核对回执；旧代次无法提交；不同画布可并行编辑 |
| S06 | IDB 失败与确认清理竞态 | 不谎报本地保存；不清除响应期间新增草稿 |
| S07 | 自动结果应用与同时输入 | 只合入结果引用；服务端保存后刷新恢复，提示词不被回填覆盖 |
| D01 | 真实批次写入部分失败 | 节点、边、素材引用、revision、回执整体回滚 |
| D02 | 真实归属、租约、幂等 | 跨账户拒绝；同键异内容拒绝；旧代次不能写；合法重放不产生新写入 |
| D03 | 真实任务与 River | task 和 job 同事务；结果归档后成功；未知计费提交不因重试再 POST |

S01–S04 已有重要 mock 用例，继续保留；它们不能替代 S05–S07 浏览器与 D01–D03 数据库验收。

现有 `canvases_integration_test.go` 是辅助函数 `exerciseCanvasPersistence`，由 `TestImageGenerationIntegration` 调用，不存在一个可以凭名称直接运行的 `TestCanvasIntegration`。实施验证应使用实际入口，并为数据库配置独立的 `TEST_DATABASE_URL`，符合现有 `/opengencanvas_auth_test_` 名称保护。没有该变量会 skip，必须报告。

### 9.3 正式浏览器交互

| ID | 操作 | 验收 |
| --- | --- | --- |
| U01 | 空白/节点/边右键，双击添加，底部添加，键盘菜单 | 上下文正确、位置正确、焦点恢复；原未接入入口保持禁用 |
| U02 | 拖线到连接点、节点主体、空白；反向添加；Escape | 连接规则不变，不重复连线，取消不创建节点 |
| U03 | 文本和提示词输入、展开编辑、中文输入法 | 输入不丢、不误删节点、不触发画布快捷键；文字焦点样式不变 |
| U04 | 模型搜索、键盘选择、比例/数值/滑块 | 约束、非法中间态、草稿恢复与历史分组正确 |
| U05 | 复制、粘贴、纯文本粘贴、剪贴板拒绝 | 原页内回退可用；新节点不继承活动任务 |
| U06 | 移动/手形切换、平移缩放、节点拖动、触屏 | 命中、边、预览同坐标；导航偏好不成为画布数据 |
| U07 | 图片生成、状态更新、生成记录、放入画布 | 显式点击才提交；恢复历史不重新生成；新输入和较新任务受保护 |
| U08 | 两标签只读/接管、刷新、网络断开恢复 | 服务端与 UI 一致；不靠模拟保存响应替代正式链路 |

当前 Vitest 配置为 Node 环境且只发现 `src/**/*.test.ts`。纯逻辑适合现有测试；组件焦点、React 提交次数和真实 DOM 命中需正式浏览器验证。若未来引入组件/浏览器测试框架，先明确必要性，不把 `.tsx` 测试放进仓库就宣称已运行。

## 10. P1 性能验收：以减少无关工作为先

P0 在固定环境记录，P1 用同一环境复测。结构性标准先成为硬要求；绝对帧率/耗时预算等目标设备确定后再定。

| 场景 | P1 必须证明 | 记录方式 |
| --- | --- | --- |
| 100/500 节点中修改一个提示词 | 无关节点内容组件不因根 store 全订阅提交渲染；当前编辑器与真实下游消费者允许更新 | React Profiler/受控计数 + trace；区分 RF 内部测量与业务渲染 |
| 同规模仅更新一个 task.progress | 正式 nodes/edges 引用和序列化文档不变；不调用新保存/IDB 草稿写入 | store 引用、save/draft 调用计数、网络 |
| 重复相同轮询响应 | 无内容变化不替换每个 task 对象；不刷新全部节点 | task/projection 引用测试 + 浏览器 |
| 连续拖动并停顿超过 2 秒再继续 | 拖动期间不保存中间位置；结束后只产生一个移动历史项 | 文档变化记录、history 长度、网络与刷新位置 |
| 仅平移/缩放 | 节点 data 不变；onMoveEnd 可按既有行为保存 viewport | 区分合法视口保存和节点保存，不能一概要求零请求 |
| 文本连续输入超过 2 秒 | 本地恢复持续有效，服务端最长等待机制未被历史分组阻断 | IDB 与请求时间线 |
| 反复打开/关闭画布和参数弹层 | 不重复注册订阅、计时器或轮询；卸载后无持续增长 | 生命周期记录、请求计数与资源快照 |

1000 节点/4000 边作为当前上限压力测量；P1 不承诺 1000 个重编辑器同时可用。样例使用合法节点/边与授权媒体，不能只测空白方框。保存耗时需区分序列化、IndexedDB、网络和数据库；P1 仍保留整图 diff，不能宣称保存复杂度已经与单次改动规模一致。

## 11. 哪些逻辑必须原样保留，哪些是刻意修正

**保留合同与语义：**

- `serializeCanvas` 仅发送素材 ID；恢复元数据、JSONB key 顺序无关比较、复制副本去掉任务绑定。
- controller 的 epoch、pending batch、localSequence、同请求恢复、500ms/约 2 秒节奏、续租及 409/423 处理。
- 生成前续租与 flush，账户 requestId，后端版本/输入核对，任务快照与归档。
- 模型变更保留输入，目录撤回不兜底，当前图片输入排序和参数约束。
- UI 基础组件、已有权限显示与键盘/触屏交互、14px 中性深色和选中编辑器布局。
- 导航模式的 localStorage 仅是偏好；不得扩展为画布保存或恢复机制。

**P1 刻意改变的内部行为：**

- 拖动位置不再逐帧进入正式文档，结束才提交。
- 去掉整 store 订阅与全量重新创建投影对象；相同任务响应保持引用。
- receiveTasks 不再兼做不可控的节点回填；只读结果展示不写正式文档。
- 历史使用明确 owner/token，消除全局 pending 被不相关控件或迟到 blur 结束的风险。
- 系统结果应用和 undo/redo 协调显式化，继续保留最新结果而不覆盖新输入。

**明确后置：** 新节点数据/端口契约、真实多端口、专属 data 迁移、DAG 服务端执行、通用任务/素材、复杂工具远端草稿、WebGL、通用命令日志/CRDT、第三方插件。现有节点视图及工具入口的独立注册已经提前到 P1，不再整体推迟到 P2。

## 12. 完成标准与本轮状态

P0 完成需要有实际基线记录；P1 完成需要：文件职责与命令入口落实、旧独立 action 清理、上述关键验收通过、没有未解释的行为/性能回归，并补充实现文档。

实施时执行 `pnpm format`、`pnpm check`，按仓库完成 `make check`；另显式运行真实数据库入口，例如在 `apps/server` 工作目录执行 `go test ./internal/httpapi -run '^TestImageGenerationIntegration$' -count=1 -v`，使用事先配置的隔离测试库。`make test-integration` 当前只覆盖 River 诊断入口，不足以证明画布保存验收。

本轮只静态复核与更新文档；没有执行上述基线、浏览器、数据库、供应商验证，没有运行格式命令去改动业务文件。现有格式脚本不包含 docs；文档使用本地链接与结构检查。实施验证报告应分别写明静态检查、构建、mock、真实数据库/队列、浏览器和真实供应商的结果。
