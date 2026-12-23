# 节点、工具注册与状态协作接口设计

当前实现的节点/工具/配置/状态归属及新增方式见 [节点扩展边界](canvas-extension-boundaries.md)。

日期：2026-10-23。本文保留面向后续阶段的完整接口设计，代码块仍包含未实现的工作区/schema 草案。P1 已落地现有节点视图、工具注册和分模块状态，真实接口与验收见 [实施记录](verification/canvas-p0-p1.md)。新增持久化类型与服务端能力仍需同步 OpenAPI、生成类型和 Go 校验。

## 1. 设计结论

- 节点数据规则、节点视图和工具分别定义，在应用装配处组合；共享稳定 ID，不互相访问内部状态。
- 节点与工具可以在代码中独立注册。新增普通工具不修改中央编辑器 JSX，不给总上下文新增 onCrop/onRedraw 等方法。
- 注册内容只包含稳定定义；用户文档、权限、任务、草稿和 QueryClient 不能存进全局 Registry。
- Zustand 仅承载适合共享订阅的客户端状态。文档与历史保持原子性；服务端数据交给 Query；工作区草稿就近管理。
- 编辑器通过窄接口协调文档、保存和执行；工具应用流程由各工具实现，不建设接收任意步骤 JSON 的通用工作流解释器。
- 注册接口只承诺前端可组合。新增持久化类型、输入端口或服务端操作，仍须增加真实合同与校验，不能仅注册组件就宣称完整功能。

## 2. 模块与依赖方向

```mermaid
flowchart TD
  Assembly[页面装配：节点定义和工具定义] --> NR[节点 Registry]
  Assembly --> TR[工具 Registry]
  NR --> Shell[共享节点壳]
  Shell --> ImageView[图片内容 / 选中编辑器]
  TR --> Host[工具入口与工作区宿主]
  Host --> Crop[裁剪组件与私有 reducer]
  Host --> Redraw[重绘组件与私有 reducer]
  Crop --> CropApp[裁剪应用流程]
  Redraw --> RedrawApp[重绘应用流程]
  CropApp --> Commands[文档命令接口]
  RedrawApp --> Commands
  CropApp --> Assets[素材服务]
  RedrawApp --> Assets
  RedrawApp --> Execution[执行会话接口]
  Commands --> Document[文档与历史 store]
  Document --> Persistence[保存控制器]
  Execution --> Persistence
  Execution --> Go[Go 任务与队列]
  Go --> Cache[Query：任务 / 素材 / 模型]
  Cache --> ImageView
  Cache --> Results[结果协调]
  Results --> Commands
```

`ImageContent` 不 import `CropWorkspace`；`CropWorkspace` 不 import 图片节点组件，也不访问 documentStore.setState。Registry 不订阅任何用户状态；工具栏把当前目标投影传给工具的纯判断函数。

## 3. 节点注册接口

### 3.1 数据规则与视图定义分离

```ts
// lib/canvas/nodes/definition.ts：纯规则，NodeDataByKind 来自正式契约映射
type NodeDefinition<K extends NodeKind> = {
  type: K
  schemaVersion: number
  createData: () => NodeDataByKind[K]
  validateDraft: (data: NodeDataByKind[K]) => readonly NodeIssue[]
  ports: (data: NodeDataByKind[K], capabilities: CapabilitySnapshot) => PortSet
}

// components/canvas/nodes/definition.ts：只描述显示与编辑入口
type NodeViewDefinition<K extends NodeKind> = {
  type: K
  label: string
  Icon: IconComponent
  defaultSize: { width: number; height: number }
  Content: ComponentType<NodeContentProps<K>>
  Preview?: ComponentType<NodePreviewProps<K>>
  Editor?: ComponentType<NodeEditorProps<K>>
  preferredTools?: readonly ToolId[]
}
```

上述辅助类型是建议名称。持久化 data 由 OpenAPI 派生，不在组件目录手工声明第二份。P1 用现有三类 data 和固定端口提供实现，P2 才升级为按类型区分的数据和真实多端口；不为接口草案提前改数据库。

`NodeContentProps` 提供只读节点展示模型、选择状态和必要的局部动作；`NodeEditorProps` 只提供该节点的输入与受校验的编辑入口。组件不得获得任意更改其他节点或覆盖整个文档的 setter。

数据规则可复用纯函数；Go 仍执行权威结构/归属/能力校验。端口输入是已发布能力的只读快照，不得拿视图组件当业务校验器。

### 3.2 图片节点示意

```ts
const imageView = defineNodeView({
  type: 'image',
  label: '图片',
  Icon: ImageIcon,
  defaultSize: { width: 480, height: 270 },
  Content: ImageContent,
  Preview: ImagePreview,
  Editor: ImageGenerationEditor,
  preferredTools: ['image.crop', 'image.redraw'],
})
```

共享节点壳负责标题、选择边框、连接点、通用操作位置和编辑器挂载。`ImageContent` 只显示素材/占位，读取自身任务状态；`ImageGenerationEditor` 管提示词、模型与参数。两者通过稳定节点 ID 和 selector 获取所需数据。

`preferredTools` 只影响推荐顺序，不决定授权，也不是工具适用性的唯一来源。图片工具也可以作用于导演台或分层节点的图片输出。节点输出应描述“哪个输出/选中素材可作为图片目标”，不能只判断 node.type === image。

### 3.3 Registry 的小接口

```ts
const nodeRegistry = createNodeRegistry({
  definitions: [textDefinition, imageDefinition, videoDefinition],
  views: [textView, imageView, videoView],
})

nodeRegistry.get('image')
nodeRegistry.listCreatable()
```

- 工厂检查重复 type、规则/视图对应关系，缺少必需定义时明确失败；不使用后注册覆盖前注册。
- 应用创建后按发布版本保持定义稳定，不在 render/useEffect 中调用 register。
- React Flow 的 nodeTypes 由注册结果构造一次，后续只更新节点数据。需要统一节点壳时，内部根据 type 查 Content/Editor，不再手写类型 switch。
- 不要求每种节点实现独立预览。缺省复用内容的轻量模式或共享外壳。
- 数据升级中的未知节点采用显式只读占位，保留数据；工具未注册与用户数据未知类型是不同情况。

## 4. 工具注册接口

### 4.1 先解析目标，再加载工作区

```ts
type Availability<T> =
  | { state: 'hidden' }
  | { state: 'disabled'; reason: string }
  | { state: 'ready'; target: T }

type ToolDefinition<T> = {
  id: ToolId
  label: string
  Icon: IconComponent
  placements: readonly ('node-toolbar' | 'node-menu' | 'selection-toolbar')[]
  resolve: (context: ToolSelectionContext) => Availability<T>
} & (
  | { kind: 'action'; invoke: (target: T, actions: ReadonlyActionServices) => Promise<void> }
  | { kind: 'workspace'; load: () => Promise<WorkspaceModule<T>> }
)
```

P1 的 action 分支用于下载等立即动作，`ReadonlyActionServices` 只包含这类动作需要的能力；修改文档的入口调用明确命令。工作区分支只加载组件和对应应用流程，不把所有工具的执行实现塞进 Registry。

`ToolSelectionContext` 是只读小投影：选中节点/输出、可用素材描述、当前是否可写、已加载模型能力及相关运行占用信息。它不包含整个 store、全量 Query 缓存或所有任务。

`resolve` 是同步纯判断，不能请求网络、修改状态或创建任务。区分 hidden（类型/输出不适用）和 disabled（适用但暂缺素材、权限或模型），返回必要原因。点击时重新解析；打开后应用时再核对，不能把打开菜单时的 ready 当永久许可。

泛型目标与工具定义必须在工厂内保持绑定。Registry 对外用 `listApplicable(context)`、`open(id, context)` 等封装派发，不暴露需要调用者强转 `any` 的泛型容器。构建时的 ID 可以从注册数组推导，或由稳定类型映射维护，不建立自定义插件语言。

### 4.2 图片目标是业务引用

```ts
type ImageToolTarget = {
  canvasId: string
  nodeId: string
  outputId: string
  assetId: string
  width: number
  height: number
  guard: TargetGuard
}
```

素材 ID 是正式引用，预览地址通过授权素材查询读取，不写入工具结果合同或节点 data。width/height 用于交互，服务端不能相信客户端提供的媒体尺寸。

`TargetGuard` 是客户端冲突检测令牌，覆盖编辑器加载代次、节点实例、输入素材/输出选择及该操作实际关心的输入字段。它不是授权凭证。删除后 undo 恢复的同 ID 节点也要重新核对实例，避免旧工作区误写。

只移动节点或编辑无关节点通常不应使裁剪草稿失效；替换了图片必须失效。重绘是否还依赖节点提示词/参数，由工具打开时的输入合同确定。服务端写入/执行仍使用 owner、租约、canvas revision、素材归属及任务输入校验。

### 4.3 裁剪与重绘定义

```ts
const cropTool = defineWorkspaceTool({
  id: 'image.crop',
  label: '裁剪',
  Icon: CropIcon,
  placements: ['node-toolbar', 'node-menu'],
  resolve: resolveWritableImageTarget,
  load: () => import('./crop/workspace'),
})

const redrawTool = defineWorkspaceTool({
  id: 'image.redraw',
  label: '重绘',
  Icon: BrushIcon,
  placements: ['node-toolbar', 'node-menu'],
  resolve: resolveInpaintTarget,
  load: () => import('./redraw/workspace'),
})

const toolRegistry = createToolRegistry([cropTool, redrawTool, downloadTool])
```

`resolveInpaintTarget` 在图片目标基础上核对公开模型目录中真实的蒙版重绘能力。目录加载失败、无对应执行适配或模型不可用时禁用，不用普通图片生成能力替代。

节点不 import 两个 workspace。Registry 的定义模块只 import 轻量元数据/纯规则；大型图片编辑库在 lazy workspace 内导入，避免注册本身将重依赖拉进首屏。

工作区通过宿主获得固定 target 与关闭请求入口，并通过各自 hook 取得窄应用接口。宿主统一提供弹层容器、焦点、遮罩和错误边界；裁剪框、画笔、草稿和结果策略留在工具内部。宿主关闭请求交给工具处理未保存/提交中状态，不能绕过工具直接卸载。

## 5. 应用接口：共享能力，分开流程

UI 不负责上传后如何原子保存，也不拼装供应商请求。每个工具使用自己的 application 模块，接受明确依赖，隐藏多步流程。

```ts
type CropApplication = {
  apply: (input: CropApplyInput, signal: AbortSignal) => Promise<CropApplyOutcome>
}

type RedrawApplication = {
  submit: (input: RedrawSubmitInput) => Promise<RedrawSubmitOutcome>
}
```

| 合同 | 输入重点 | 返回结果 |
| --- | --- | --- |
| CropApplyInput | 固定图片 target、裁剪矩形/变换、该工具已确定的结果意图、应用幂等身份 | saved（素材/节点及确认 revision）；或 conflict / recoverable-failure |
| RedrawSubmitInput | 固定图片 target、蒙版素材引用、提示词、模型修订/参数、该工具结果意图、提交身份 | accepted（任务/目标节点）；或 conflict / rejected / outcome-unknown |

结果意图用各工具自己的有限类型。示例中的“新建节点”不是全局默认，也不要求界面一定增加一个结果方式下拉框。工具不能任意返回待执行 JS 或无限制 patch 让宿主照单执行。

这些流程共享下列窄能力，由装配处注入各自实际需要的子集：

| 能力 | 允许做的事 | 不暴露 |
| --- | --- | --- |
| document commands | 创建结果节点、受约束替换结果、读取目标、一次文档事务 | setState、任意重写整图 |
| persistence | flush、读取已确认版本/资格、请求回执核对 | 强制改 revision、绕过租约 |
| assets | 授权读取、上传及最终素材引用 | 任意供应商凭据或未授权 URL |
| execution | 按正式操作合同提交、查询、恢复同请求 | 原始 River 入队、上游 HTTP POST |
| catalog | 按 operation 获取已发布能力 | 管理员密钥和可写模型配置 |

命令、上传、保存、提交的先后顺序写在 crop/application 与 redraw/application 内；编辑会话仅提供装配和通用一致性保护。这样不会从一个巨型 CanvasEditor 变成一个巨型 editor-session。

## 6. 建议目录结构

以下为落位示意，按真实功能逐步建文件。纯规则和视图通过定义装配关联；不创建所有工具通用的 features 总目录。

```text
apps/web/src/
  pages/canvas/
    canvas-page.tsx                 # 页面生命周期和 provider
    canvas-extensions.ts           # 组合内置节点与工具定义，无用户状态
  components/canvas/
    canvas-editor.tsx              # React Flow 宿主
    canvas-node.tsx                # 共享节点壳
    nodes/
      definition.ts
      registry.ts
      image/
        view.ts                    # 图片视图定义
        image-content.tsx
        image-editor.tsx
    tools/
      definition.ts
      registry.ts
      tool-host.tsx                # 通用容器与加载/关闭协作
      crop/
        definition.ts              # 轻量注册项
        workspace.tsx              # 裁剪 UI，加载后才引入重依赖
      redraw/
        definition.ts
        workspace.tsx
  lib/canvas/
    editor-session.ts              # 装配命令/保存/执行接口
    commands.ts
    history.ts
    save-controller.ts
    persistence.ts
    task-state.ts                  # 缓存合并和结果应用纯规则
    nodes/
      definition.ts
      image.ts                     # 图片草稿/端口规则
    tools/
      image-target.ts              # 图片目标判断，不导入 React
      crop/
        draft.ts                   # 矩形/变换/reducer/局部撤销
        application.ts             # 裁剪结果应用流程
      redraw/
        draft.ts                   # 蒙版/画笔/输入/reducer
        application.ts             # 重绘提交流程
  stores/
    canvas-document-store.ts        # 正式文档和历史
    canvas-session-store.ts         # 仅确有细粒度跨组件共享需要时建立
  hooks/
    use-canvas-persistence.ts
    use-model-catalog.ts
    use-image-generation.ts         # 逐步接入正式工具操作合同
    use-crop-workspace.ts           # 连接裁剪 reducer 与 application
    use-redraw-workspace.ts
  services/api/
    canvases.ts
    models.ts
    image-generation.ts
    assets.ts                      # 新上传能力实际落地时建立
  types/                           # 契约衍生类型
```

视图 definition 不承载 data schema；lib 内的工具规则不 import TSX。小型控件可以留在 workspace.tsx，不要求按每个按钮建文件。图片与视频必须分别注册独立节点和编辑器，不以一个媒体组件分支承载两种业务。共用部分仅提取节点壳、提示词输入与模型参数控件；任务、结果展示和执行入口由对应类型负责。

Go 延续 `internal/canvas`、`models`、`generation`、`storage`。重绘需增加明确操作输入解析和执行适配；HTTP handler 只解析请求。P4 才引入通用 Run/Step 编排，不为一个裁剪工具先建立微服务。

## 7. 各状态模块如何交互

| 所有者 | 内容 | 发布给谁 | 允许触发的外部修改 |
| --- | --- | --- | --- |
| document store | nodes/edges/正式输入/结果引用/历史 | Flow 投影、节点 selector、保存控制器 | 不主动请求任务或模型 |
| session state | 选择、导航、活动工具身份 | 工具栏、宿主 | 通过命令修改文档，不能直接覆盖 |
| persistence controller | 编辑资格、revision、在途批次/回执/保存状态 | 页面、命令入口、execution | hydrate 或确认保存；不驱动工具草稿 |
| Query cache | 模型、素材元数据、任务与输出 | 节点、工具可用性、历史、结果协调 | 仅结果协调可在检查后发文档命令 |
| execution session | 当前任务绑定、提交 requestId/请求体、未知响应恢复 | 任务按钮、状态展示、结果协调 | 提交/恢复请求、更新绑定；不改用户输入 |
| crop workspace | 裁剪框、比例、视图、局部撤销、导出阶段 | 当前工具 UI | apply 调用裁剪 application |
| redraw workspace | 蒙版笔画、画笔、提示词/模型草稿、校验 | 当前工具 UI | submit 调用重绘 application |

协作规则：

1. 用户输入通过命令更新文档和历史，保存控制器只订阅这类正式文档变化。
2. 任务查询先经 task-state 合并到 Query 缓存，保留旧响应保护；结果协调检查绑定与目标后才发结果应用命令。
3. 模型目录变化只更新 Query 和工具可用性；已有节点/工具草稿保留输入并显示冲突，不自动改成新默认值。
4. 选择变化只更新 session；打开工作区后目标固定，不能因为选中另一个节点就悄悄切换工具输入。
5. 工具取消只清理自己的草稿/预览资源，不撤销其他画布编辑；接受任务后关闭工作区不等于取消服务端任务。
6. 失去编辑资格时 controller 禁止新的命令/执行，工具保留草稿并停止应用；已接受任务继续。恢复后先加载和核对目标。
7. hydrate 以加载代次协调：先禁止写入，替换文档及执行绑定，清理不再有效的交互，再开放操作。迟到回调携带旧代次时不应用。

没有 store A 与 store B 双向同步的 effect，也不建立一个全局事件总线广播全部变化。生命周期订阅可以用于任务流入、controller 状态和文档自动保存，但每种数据只能有一个可写所有者。

任务缓存建议按账户/任务 ID 维护统一实体，历史和画布查询维护 ID 索引；批量请求经同一 merge 函数写实体。节点只观察缓存，不各自轮询。换账户清理对应缓存，记录最新绑定的代次；不能依赖网络响应先后决定新旧。

## 8. 示例 A：图片节点裁剪

**仅为流程示例，假设裁剪成功后新建图片节点，原图保留。这个默认结果行为尚未由用户确定。** 另一种行为是通过相同应用接口更换当前节点的素材引用，不覆盖原素材文件。

### 打开与编辑

1. 选择图片节点 N1，工具 Registry 得到当前图片输出 A1，裁剪 resolve 返回 ready。
2. 打开时重新解析并固定 target；加载 CropWorkspace。打开本身不修改文档、不上传、不创建任务。
3. 素材 Query 提供授权预览，裁剪框使用原始图片像素坐标；缩放显示仅做坐标转换。矩形与比例使用局部 reducer，画布 undo 不接管裁剪框操作。
4. 目标改变、删除或权限丢失时保留当前草稿，提示重新核对；不自动对另一张图裁剪。

### 点击应用

```mermaid
sequenceDiagram
  participant UI as 裁剪工作区
  participant App as CropApplication
  participant Save as 保存控制器
  participant Asset as 素材接口
  participant Doc as 文档命令
  UI->>App: apply(target, rectangle, resultIntent)
  App->>Save: 确认现有文档与输入版本
  App->>App: 校验并导出裁剪图片
  App->>Asset: 幂等上传裁剪产物
  Asset-->>App: 已归档 assetId=A2
  App->>Doc: 核对目标后创建 N2（一次命令）
  Doc->>Save: 自动保存 / 显式等待 flush
  Save-->>App: 确认保存 revision
  App-->>UI: saved
```

- 应用入口绑定一份不可变裁剪输入与 applicationId；禁止重复点击产生多个上传/节点。节点 ID 由本次应用固定，重试复用。
- 若图片只是任务临时预览，应用前要确认其正式来源引用已保存，或走明确的授权素材输入合同；不能假设当前 node.data 已经等于屏幕显示结果。
- 本地导出遵守图片尺寸/像素预算、方向与格式约束，使用有权读取的图片，不信任剪贴板 URL。后端检查上传内容、归属、MIME/尺寸，返回正式素材引用。
- 上传后再次核对 target guard；上传过程中图片被替换，不能强行创建基于错误来源的结果或覆盖当前节点。产物保留可恢复引用，用户可明确决定后续应用。
- 新节点 N2 只引用 A2，不继承 N1 的活动任务绑定。是否同时创建来源连线由该工具合同规定，不能把血缘关系默认变成下一次生成的输入依赖。
- 上传完成不等于画布保存完成。若创建命令已成功、保存响应未知，保留该命令及原保存批次，显示待确认；重试走保存回执，不再次创建 N2。
- 取消发生在文档应用前可放弃预览；已上传但未引用素材由有保留期的清理机制管理。文档已应用后如需回退，走显式撤销，不能静默假装从未修改。

当前仓库尚无完整裁剪上传链路。此示例依赖正式素材上传、幂等回执与未引用素材生命周期合同，属于 P3 工作，不能用本地 blob URL 或假上传验收替代。

## 9. 示例 B：图片节点蒙版重绘

**仅为流程示例，假设提交前创建结果节点 N2，任务在 N2 上展示。该结果策略尚未确定；这里用于说明离线执行与任务绑定。**

### 打开与编辑

1. 以 N1 的图片 A1 创建固定 target；需要模型目录明确支持 image.inpaint（操作 ID 仅为建议名）。
2. 工作区局部保存蒙版笔画、画笔、提示词与模型/参数草稿。画笔移动不触发画布自动保存。
3. 蒙版坐标与 A1 原始尺寸对应，合同明确黑/白/透明区域含义及边界；协议适配器负责转换到上游格式。
4. 工具提示词先属于工作区草稿，不自动覆盖 N1 的提示词。目录修订变化时保留输入，要求修复冲突后提交。

### 点击生成

```mermaid
sequenceDiagram
  participant UI as 重绘工作区
  participant App as RedrawApplication
  participant Asset as 素材接口
  participant Doc as 文档命令与保存
  participant Exec as 执行会话
  participant Go as Go / River
  UI->>App: submit(target, mask, prompt, model)
  App->>Asset: 上传蒙版
  Asset-->>App: maskAssetId
  App->>Doc: 创建配置好的 N2，保存并确认版本
  App->>Exec: 不可变提交内容 + requestId + revision
  Exec->>Go: 提交受校验的重绘操作
  Go->>Go: 冻结输入/配置，任务与 River 同事务
  Go-->>Exec: accepted(taskId)
  Exec-->>UI: 已接受，可关闭工作区
  Note over Go: 浏览器关闭后继续执行与归档
  Go-->>Exec: 查询返回已归档结果
  Exec->>Doc: 满足条件时应用结果并普通保存
```

- 创建 N2 与必要输入引用是一条组合编辑命令；N2 的重绘操作数据、蒙版引用和参数需要正式节点/操作合同，不能塞进未经校验的任意 metadata。
- 当前 imageInput 与图片任务创建接口只覆盖既有图片输入，不能直接表达蒙版重绘。本例需要新增操作输入解析、公开能力和供应商适配；Go 根据已保存目标配置与授权素材解析，不相信客户端传来的任意输入列表。
- 提交前检查 A1/蒙版归属、尺寸/角色、目标、租约、revision、模型能力及参数。任务接受冻结提示词、素材角色、模型修订与加密连接策略，River Args 继续只携带安全标识。
- 新建 N2 后提交被明确拒绝：保留 N2 配置与错误，允许修复或撤销，不因为错误自动删掉用户可能已编辑的节点。
- 创建任务响应未知：execution session 保留 requestId 和原请求体；刷新恢复需要版本化的执行请求日志/服务端查询合同，不能仅靠 workspace 的 useState。该日志独立于画布保存日志，按账户/画布隔离且无密钥。核对/重放同一请求后才能决定是否新建任务。
- 普通重试不产生新 requestId；输入修改后的新执行使用新身份，先处理旧未知请求，防止重复费用。计费 POST 结果未知时 Worker 不自动重发。
- 蒙版上传和创建目标节点不在业务任务 + River 的同一数据库事务内；二者先完成，接受任务才是该原子事务。前置步骤失败有各自恢复策略，不声称整个浏览器流程是单个事务。
- N2 接受任务后最新绑定由服务端记录。关闭页面、失去租约不停止任务；返回时查询并恢复展示，应用结果需要有效写资格。
- 结果晚到时只改仍存在、仍绑定该任务的 N2 的结果引用，不覆盖新的提示词、参数或较新任务；删除 N2 后只保留历史，不重建节点。

若产品最后决定“成功后再创建节点”，任务需保存结果应用意图，页面恢复后再通过命令创建；不能让 Worker 为了效果回填直接修改画布。该变体会增加离线应用幂等设计，届时按工具合同选定，不能两种路径混用。

## 10. 工具生命周期与性能

单节点局部更新为已确认要求：节点视图按 ID/字段订阅，工具只订阅自己的目标，Query 任务更新按任务 ID 保持未变化实体引用。注册定义、nodeTypes、组件 key 和动作引用保持稳定；不得以节点参数或任务状态改变整个编辑器 key。编辑结果只替换受影响节点及实际依赖，不重新生成全部节点展示对象。验收需检查无关节点没有额外业务渲染/挂载，焦点、输入草稿、媒体播放状态及视口不被重置。

裁剪可用 editing → exporting → uploading → applying → saved；重绘可用 editing → uploading-mask → saving-target → submitting → accepted。失败按发生阶段保留可恢复信息。两者不强制共用一串相同状态，只共用宿主所需的 canClose、busy、error 等展示协议。

工具私有状态在关闭后释放；已接受任务和未知提交恢复状态由执行会话/持久日志继续管理。重型图片对象、对象 URL、事件监听与 Worker 必须清理。轻量裁剪不因“可扩展”先建独立 Zustand store，复杂时间线需要共享订阅时可使用工作区实例 store。

工具可用性按当前选中输出和目录修订计算，不对全图每帧运行所有 resolve。工具未打开时不挂载编辑器；拖动裁剪框/画笔不重渲染画布。关闭、重复打开和切换节点的生命周期必须测量。

## 11. 可验收标准与分阶段落地

| 验收项 | 要证明的结果 |
| --- | --- |
| 注册完整性 | 重复节点/工具 ID、缺失必需视图明确失败；没有静默覆盖 |
| 扩展局部性 | 加一个节点视图或同类工具，只增加自身模块/装配项；中央编辑器和全局回调类型无需加分支 |
| 目标适配 | 图片工具可用于不同节点的图片输出；无素材/无权/无重绘模型时原因准确 |
| 状态隔离 | 画笔、裁剪框、搜索变化不触发文档保存；工具取消不回滚别人的文档修改 |
| 输入冲突 | 换素材、删除/恢复节点、hydrate、目录修订时不会误应用旧草稿；无关移动不误判冲突 |
| 结果应用 | 创建/替换行为按工具合同；素材不可变；一个应用只生成一组文档修改 |
| 未知响应 | 上传、画布保存、任务创建分别恢复；不重复建节点、不重复生成 |
| 权限和离线 | 只读不写文档；接受任务后关闭页面仍完成；旧结果不覆盖较新输入/绑定 |
| 资源释放 | 未打开工具不加载重依赖；关闭后释放本地资源；执行恢复记录仍可核对 |

P1：注册现有节点视图和真实简单动作，拆状态所有权，验证独立注册/实例隔离；不为了演示先接假裁剪/假重绘。

P2：升级正式节点数据、端口与素材引用合同，支撑后续重绘输入和复杂输出。

P3：按已确认的逐工具结果行为完成裁剪/重绘、上传、执行输入与恢复合同，进行真实保存/数据库/浏览器验收；付费供应商验证单独报告。

本轮未改业务代码、未编译接口草案、未实现上传或重绘，也未进行运行验收。待确定的产品项仍包括裁剪/重绘结果默认位置及轻量工具草稿关闭后的保留策略；复杂编辑器远端草稿方向已确认。
