# Canvas P0/P1 实施与验收

日期：2026-10-23。节点业务职责的后续修正与当前接入方式见 [节点扩展边界](../canvas-extension-boundaries.md)；下方首轮记录中的 execution store、通用 generation/task-cache 和命令位置已迁移，以该文档为准。范围是保留现有功能的前端架构改造。本文记录实际实现；整体方案、[阶段计划](../canvas-p0-p1-plan.md)、[长期注册设计](../canvas-registration-state-design.md) 中的 P2–P5 仍是后续工作。

## 本次落地的边界

| 模块 | 实现与职责 |
| --- | --- |
| `stores/canvas-document-store.ts` | 每画布独立的 nodes、edges、名称、视口、past/future；文档变化和历史同次发布 |
| `stores/canvas-session-store.ts` | selectedId、编辑资格、hydration；资格由保存控制器协调，不能当服务端授权 |
| `stores/canvas-execution-store.ts` | nodeId→taskId、提交中状态、失败重试所需的原输入；不复制任务实体 |
| Query | 模型目录和任务实体；按编辑器作用域隔离，按单个 taskId 选择订阅；保留晚到响应的版本/状态保护 |
| `lib/canvas/editor.ts` | 创建上述实例与命令接口，协调历史、加载和受约束的结果应用。`read()` 只是同步读取快照，不是可订阅的总 store |
| `lib/canvas/commands.ts` / `clipboard.ts` / `task-cache.ts` | 不依赖界面的节点/边变换、剪贴板校验、任务合并与结果对账 |
| `hooks/use-canvas-data.ts` | 单节点任务、相关上游输入、目录订阅及带 owner token 的输入历史分组 |
| `hooks/use-canvas-flow.ts` / `lib/canvas/flow-projection.ts` | Flow 投影、测量、拖动预览。内容不放入 Flow `data`；同一节点仅传稳定 nodeId |
| `components/canvas/nodes/*` | 文本、图片、视频独立注册 Component；图片和视频各有节点组件与 Editor，共享壳仅处理连接、选中和布局 |
| `lib/canvas/tool-registry.ts` / `components/canvas/tools/*` | 工具独立注册、适用类型、显示位置、禁用条件与执行；执行时重新检查资格和节点是否仍存在 |
| `canvas-toolbar.tsx` / `canvas-menus.tsx` | 保留现有控件与交互，消费注册定义；剪贴板浏览器交互移入 `use-canvas-clipboard.ts` |
| `CanvasSaveController` | 保存、租约、冲突、IndexedDB 恢复与 beforeGenerate；只改接入接口及文档订阅，串行保存状态机沿用 |

菜单、弹层、搜索、数值输入草稿、拖动坐标、测量、指针和剪贴板回退就近保留在 React state/ref 中。没有为了分层建立额外可写文档，也没有把所有临时状态放进 Zustand。

旧 `stores/canvas-store.ts`、`components/canvas/node-types.ts` 已移除；没有保留双写过渡 store。保存接口、Go 业务、OpenAPI、Goose、River 和素材访问协议未改变。

## 注册入口与新增方式

节点的当前接口是 `NodeDefinition`：`type / label / Icon / Component / Editor? / acceptsInput / size`。在 `components/canvas/nodes/builtins.ts` 装配定义，注册表创建一次，遇到重复类型直接报错。Component、选中后的 Editor 和共享节点壳分别维护；图片任务/只读结果投影属于 ImageNode，视频不订阅图片任务；NodeTypes 的组件引用稳定。

工具的当前接口是 `ToolDefinition`：`id / label / placements / nodeTypes? / mutates / shortcut? / disabled? / run`。在 `components/canvas/tools/builtins.ts` 装配定义。`ToolContext` 只提供读取与编辑命令能力，以及剪贴板、下载等宿主操作；不直接暴露 QueryClient、store 写入口、加载或编辑资格设置方法。节点菜单由注册表生成；复制、粘贴、创建副本、删除、撤销/重做的快捷键也经过统一工具执行入口。

P1 已注册文本、图片、视频视图以及现有可用工具。新增普通节点菜单工具不需要修改中央编辑器 JSX。新增持久化类型仍需要同步 `NodeKind`、data 合同、API 与 Go 校验；注册组件不会自动获得服务端能力。复杂工具工作区、工具参数 schema、裁剪和重绘的真实素材/生成操作继续在 P2/P3 实施，没有添加假入口或擅自决定结果位置。

## 更新与保存路径

1. 输入 → 编辑命令 → 只替换目标节点对象，其余节点与边保持引用。
2. 节点按 id 订阅文档。Flow 只订阅身份、坐标、测量与选中状态；纯内容更新返回原 Flow 数组及对象。相关上游输入变化才重新计算该节点的生成校验。
3. 保存控制器观察文档变化，保留在途新编辑，不把旧响应回写到当前文档。名称/视口更新不进入节点编辑历史。
4. 拖动只更新本地位置预览。结束时批量提交最终位置，一次撤销恢复整次移动；键盘移动没有拖动生命周期，直接作为一次命令提交。
5. 任务进度只进入 Query。成功结果由当前 nodeId→taskId 绑定核对，只给存在且仍绑定该任务的节点应用素材引用，不覆盖输入、不重建删除节点、不新增用户历史；undo/redo 同次对账结果。
6. 只读页面可以显示已完成任务的结果投影，但不因此修改文档或启动保存。

## 自动验证

| 验证 | 结果与范围 |
| --- | --- |
| 改造前 `pnpm check` | 通过；保存原源码基线与校验输出 |
| 改造后 `pnpm format`、`pnpm check` | 通过：格式、lint、tsc、42 项 Vitest（含本次图片/视频拆分回归）、生产构建 |
| `go test ./...`、`go vet ./...` | 通过；该轮未设置数据库环境，数据库结论来自下一项 |
| `python3 tests/integration/test-auth.py` | 独立 PostgreSQL 数据库、`-race`；账户、模型、图片生成/画布保存、River 真实队列/事务验证通过；结束后删除该测试库 |
| 新增回归 | 100/500/1000 节点引用与投影稳定性、无效命令无历史、多节点移动单次发布、历史 owner 防串扰、系统结果不进入用户历史、只读结果不写文档、迟到/删除保护、无关边引用、工具重复/过期调用和节点注册校验 |

数据库画布验证实际由 `TestImageGenerationIntegration → exerciseCanvasPersistence` 执行；不把只跑 River 诊断当成画布数据库验证。既有保存并发测试继续保留：在途编辑、未知响应同体重试、撤销未确认请求、回执恢复、409 停写、400 修正后新建请求。

构建有与基线相同的第三方 `use client` 指令警告；不是 TypeScript、lint 或运行错误。

## 正式路由浏览器验收

使用隔离 PostgreSQL、正式 Start 路由与 Go API、真实账户/权限、River 与磁盘素材；只用既有 `IMAGE_TEST_UI` 测试模式替换图片上游 HTTP transport。未使用生产鉴权绕过，未调用付费供应商。

通过的场景：

- 从工作台创建画布；文本输入与自动保存。
- 从节点输出连接菜单创建图片节点及连线；一次撤销同时删除节点与连线，服务端保存有序端口正确。
- 图片参数 16:9→9:16→16:9；仅目标节点更新。
- 用户主动提交生成，任务实际接受后继续修改提示词；成功结果、修改后的提示词同时保留。刷新后图片实际加载成功。
- 拖动中没有 batch 请求；结束后只有目标节点 position 更新。一次撤销恢复位置且保留已完成图片，再重做与刷新恢复位置。
- 在真实 batch 已提交后丢弃响应：两次请求体与 requestId 一致，服务端数据正确。
- 在首次成功响应丢失后、自动重试前刷新：通过正式保存回执核对恢复文本。
- 第二标签页只读；确认接管后原页的文本输入与添加节点入口变为只读/禁用。
- 浏览器运行未出现 JS 错误。

## 局部更新对照

使用相同浏览器、隔离 API 与 100/500/1000 节点数据集，分别运行改造前备份源码与最终 P1 源码。每组聚焦一个文本节点后输入 9 个字符。数据包含文本、图片和视频节点，未把离屏节点虚拟化隐藏。

| 节点数 | 改造前更新的节点实例 | P1 更新的节点实例 | P1 CanvasEditor 内容输入重渲染 | P1 节点重新挂载 |
| --- | ---: | ---: | ---: | ---: |
| 100 | 100 | 1 | 0 | 0 |
| 500 | 500 | 1 | 0 | 0 |
| 1000 | 1000 | 1 | 0 | 0 |

三组均保持输入焦点、已有 textarea DOM 和视口。保存状态组件及页面装配仍会因保存状态更新，这不等于重绘所有节点。参数变化引起尺寸更新、拖动位置变化、选中与连接提示，允许对应几何或相关节点更新。

采样依据是 React DevTools commit hook、PerformedWork 标记与相邻提交的 fiber 身份共同判断，排除被直接复用的子树；另核对 DOM 身份、焦点和视口。工具自带的总 render 汇总包含复用子树，不作为本表依据。这是开发构建中的局部更新验证，不是生产帧率、端到端输入延迟或最大容量承诺。

可复查的汇总：render-results.json。本地原始数据、改造前源码备份、`profile-install.js`、`profile-before.py`、`profile-browser.py`、测试/构建日志位于 `.runtime/canvas-p1-baseline/`。复验需先按现有 `IMAGE_TEST_UI` 测试入口启动独立数据库/API，再以 `API_PROXY_TARGET`、`API_INTERNAL_URL` 指向该 API 启动正式前端。浏览器启用 React DevTools，聚焦后开始记录；不要把加载/首次测量纳入连续输入采样。

## 后续范围

- P2：节点专属 data、端口/能力/schema 与更多节点类型的前后端合同。
- P3：裁剪、重绘及工具工作区；逐工具确认结果应用方式。
- P4/P5：服务端分组持久执行、复杂编辑器远端草稿与历史修订。
- 生产性能仍需覆盖更多图片资源、视频播放、密集连线与复杂编辑器。当前视频节点没有实际视频播放功能，本轮不能声称验证了视频播放不中断。

## 图片与视频节点拆分修正

用户指出仅注册两个类型、共用 `MediaNode` 不符合独立扩展边界。本次删除 `media-node.tsx` 和业务混合的 `prompt-editor.tsx`，改为：

- `nodes/image/image-node.tsx`：图片内容、图片任务进度/错误、只读图片结果投影。
- `nodes/image/image-editor.tsx`：图片提示词、模型参数与图片提交/原请求重试入口。
- `nodes/video/video-node.tsx`：独立视频节点，不读取图片结果、不订阅图片任务；尺寸不使用 ImageAsset 元数据。
- `nodes/video/video-editor.tsx`：独立视频提示词、模型参数与视频执行入口；当前后端未接入视频生成，入口禁用并说明原因，不调用图片 API。
- `canvas-node.tsx`：按 nodeId 订阅并选择已注册 Component；`canvas-node-shell.tsx` 只管理节点外壳、连接、选中和布局。
- `prompt-editor-frame.tsx`、`prompt-input.tsx`、`model-controls.tsx`：复用容器、输入和参数控件；参数控件通过 children 插入执行按钮，不拥有任务订阅或提交逻辑。

图片任务绑定与成功结果应用同时增加节点类型检查。持久化合同仍沿用现有 CanvasNode/Go API，没有借本次视图拆分引入视频素材或视频任务的虚假合同；视频播放、生成及对应服务端契约仍待后续阶段接入。

本次修正重新执行 `pnpm format`、`pnpm check`：42 项测试、格式、lint、类型和生产构建通过。新增测试验证独立组件/编辑器、图片素材不会被视频渲染或参与视频尺寸计算、视频执行禁用，以及错误图片任务不能绑定/写入视频节点。Go 代码、数据库结构和保存状态机未改；前述完整 Go/数据库测试属于首轮 P0/P1 验证，不作为本轮重跑结论。

本轮通过隔离 PostgreSQL、正式路由和 Go/River 测试夹具重新验证：

| 场景 | 结果 |
| --- | --- |
| 100/500/1000 节点下文本逐字输入 | 每组仅 1 个 CanvasNodeView 更新，CanvasEditor 0 次更新；无节点重挂载，输入 DOM/焦点/视口稳定 |
| 图片与视频分别逐字输入 | 各自仅目标节点、对应编辑器及参数控件更新；另一类型节点 0 次更新；无重挂载 |
| 视频展开编辑、自动保存、刷新恢复 | 提示词保留；恢复为 VideoNode/VideoEditor，生成入口仍禁用 |
| 图片参数调整、提交与结果到达 | 模拟上游出图成功，真实 River/磁盘归档；图片结果只更新目标图片，VideoNode 0 次更新。提交期间 CanvasEditor 有 1 次更新，并非整图节点重渲染 |
| 图片刷新恢复 | 正式保存读取返回 assetId，授权补充图片元数据；图片正常显示，视频没有图片结果 |

浏览器未报告 JavaScript 错误。本轮无真实供应商付费验证。精简渲染数据见 图片/视频拆分结果，详细本机日志位于 `.runtime/canvas-node-separation/`。
