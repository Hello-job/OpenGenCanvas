# Agent 两行输入区与拼音组合输入

2026-10-30。按用户最新要求，将默认正文高度设为能完整输入两行，长内容达到上限后内部滚动；同时修复应用同步打断组合输入的路径。

## 实现

- Agent 正文使用 `min-h-12 max-h-48 overflow-y-auto overscroll-contain`，文字 14px、行高 20px、上下各 4px 内边距。正文最低 48px，可容纳两行；增长到 192px 后内部滚动。工具栏、上传预览和权限布局沿用原组件。
- 同步外部草稿、图片名称及技能元数据前检查真实 `editor.view.composing`。组合输入期间不调用 `setContent`、标签修改事务或重设选区，避免旧草稿和后台更新改写候选文字。输入焦点处理同样避开组合输入。
- @ 建议列表在组合输入期间不启动，避免自动聚焦搜索框打断输入。正文与引用搜索均保护 `isComposing` 和 `keyCode=229`；正文另检查编辑器 composing 状态，确认候选用的 Enter 不触发发送。
- 未降低业务轮询频率，没有更改上传、保存、生成、请求幂等或权限逻辑。现有引用顺序插件对相同顺序不追加事务的行为保留。

## 复现与测试

使用真实 Tiptap / ProseMirror 实例和合成 CompositionEvent，先运行新测试，观察到组合输入中的 `已有内容 ni` 在三次旧草稿重渲染后被恢复为 `已有内容 `；技能名称也会在组合输入中被改写，229 确认键会调用发送回调。修复后对应回归通过。

回归还覆盖：组合输入期间不打开 @ 选择器、确认后正常同步元数据、确认后仍允许主动 Enter 发送，以及非组合输入时仍可主动替换草稿。引用搜索补充组合输入与 229 按键均不选择图片或触发上传。没有把 IME 状态设置为固定 mock；测试通过编辑器的真实 DOM 事件进入 composing 状态。

`pnpm format`、`pnpm check` 通过：格式、lint、TypeScript、358 项 Web 测试、9 项运行时测试和生产构建。定向 3 个文件共 15 项测试通过。日志位于忽略目录 `.runtime/agent-ime-before.log`、`.runtime/agent-ime-after.log`、`.runtime/agent-ime-check.log`。

## 正式路由验证

在独立的 `/agent` 测试标签页验证，没有改写用户现有标签页的草稿，也没有发送请求：

- 两行正文 clientHeight=48、scrollHeight=48；外层表单高 112px。
- 24 行正文 clientHeight=192、scrollHeight=488；外层表单高 256px，发送按钮仍可见、点击区域 32px。
- 真实滚轮将正文滚到 scrollTop=0，长内容可在输入区内访问，页面布局不随全部正文增高。
- 浏览器记录到的 console error 为 0。截图 `.runtime/agent-ime-20261030/two-lines.png`、`long-text.png`、`result.png`。

## 边界

组合输入自动回归使用真实编辑器与合成事件，未通过系统拼音候选窗或实体软键盘实机验证。因此可确认应用回写、弹层与确认键保护路径已修复，不把该结果等同于所有输入法和浏览器组合均已验证。开发服务整页热重载本身仍会中断浏览器中的输入法会话，本次未改动开发服务重载机制。Go、数据库和付费供应商未新增验证，本次没有服务端或数据契约变化。

对照了当前安装版本的编辑器源码和 [ProseMirror 输入事件实现](https://github.com/ProseMirror/prosemirror-view/blob/master/src/input.ts)，以本仓库锁定版本的行为为准。

## 删除拼音复查（2026-11-09）

### 根因与实现

正式 `/agent` 路由使用 Chrome 原生 `Input.imeSetComposition` 复现 `nihao → ni` 后取消/确认失效。对 DOM Selection 写入记录调用栈，发现 ProseMirror 读取原生删除产生的 DOM 变更时会探测 Backspace 处理器；Tiptap Mention 即使没有命中图片，也通过 `editor.commands.command` 派发空事务。此时编辑器文档仍是删除前的拼音，更新 view 会按旧文档重绘，调用 `Selection.collapse`，破坏浏览器的原生组合。Tiptap core keymap 同样使用 eager command 路径。单靠 `event.isComposing` 或 React effect 中的 `view.composing` 判断挡不住这条内部调用链。

正文改用 `@tiptap/pm` 标准 `baseKeymap`，停用 core keymap 与 Mention 内置快捷键。保留 Mention 原子节点、解析、渲染和 Suggestion；未处理的删除不派发事务，不添加拼音字符串、浏览器型号或按键序列特判。新增回归直接模拟尚未入库的原生 DOM 删除，修复前观察到两个不必要的事务，修复后不再派发。

同时收敛原有更新链路：编辑器选项只初始化一次；`useAgentPromptSync` 区分父组件回传与明确的外部修改。组合期间不发布临时正文，结束后等待 ProseMirror 的 DOM 处理，再同步延后的外部修改并发布确认文本。元数据修改和技能切换在原文档内完成；普通回传不调用 `setContent`，插入引用不再手动重复通知父状态。超限引用通过事务过滤拒绝，保留原文档和选区，不在更新回调中整篇回滚。

### 验证

- 定向 4 个文件、30 项测试通过：正式 Agent 输入组件、引用事务及撤销、富文本序列化与提交恢复。覆盖组合期间删除、后台旧草稿重渲染、组合结束补同步、外部恢复、权限解锁后的配置稳定、技能切换撤销、超限引用，以及无效 Backspace 不派发事务。
- 改动的 4 个 TypeScript 文件通过 Oxfmt、Oxlint（包括失效禁用注释检查）及 Web `tsc --noEmit`。没有运行全量 `pnpm check` 或生产构建。
- 浏览器使用运行中 API 对应的正式 `http://127.0.0.1:3032/agent`，正常登录，独立浏览器会话。原生 IME 验证 `nihao → ni → 取消`、已有中文后组合并确认“你”、原生 Backspace 和撤销。7 个采样点正文与 DOM 一致，段落 DOM 身份保持，编辑器重配置次数为 0，表单内编辑器外没有拼音残留。只有拼音的草稿始终保持发送禁用。
- 该原生 IME 流程记录 26 个浏览器输入/组合事件、0 个 JavaScript 异常、0 个 POST。额外用临时图片原子节点验证单次原生 Backspace 删除引用并保留正文；该节点只用于本地编辑器验证，不上传或保存素材。证据位于忽略目录 `.runtime/agent-ime-20261109/browser.json`、`committed.png` 和 `image-backspace.json`。

本轮浏览器验证通过 Chrome 原生 IME 协议驱动，未用 macOS 系统拼音候选窗或实体移动设备。未修改服务器、权限、数据库、保存、计费或提交恢复合同，因此没有新增数据库或真实付费供应商验证。
