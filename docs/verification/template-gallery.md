# 模板广场验收（2026-11-09）

## 范围

正式 `/tools/image-generator` 保持左侧生成、右侧广场/历史的固定布局：分类/电商类型/名称搜索只更新右侧；使用模板仅更新左侧对应原有配置。未选模板的新创作默认为自由创作1张；没有继续编辑或进入预览的中间阶段。后台仍提供启用发布目录，未改 API、数据库、权限、草稿写入、生成接受、版本快照或旧记录数据。没有添加设计图里的模拟模板。

分类按已发布 `category`，类型按已有 `productTool`；电商普通图片模板进入商品场景筛选。现有场景初始模板仍属于摄影，不自行覆盖管理员分类。具体业务输入范围沿用现有合同，本轮不实现新的多场景清单或多参考批量生成。

## 静态、测试与构建

- 改动的 6 个 TS/TSX 文件 Oxfmt、Oxlint 通过；web `tsc --noEmit` 通过。
- `pnpm --filter @opengencanvas/web exec vitest run src/pages/tools/image-generator/__tests__/template-gallery.test.tsx src/lib/image-creations/__tests__/templates.test.ts`：9 项通过。
- `pnpm --filter @opengencanvas/web exec vitest run src/pages/tools/image-generator/__tests__/image-generator-page.test.tsx`：4 项通过。
- `pnpm --filter @opengencanvas/web exec vitest run src/lib/image-creations/__tests__/use-image-creation-draft.test.tsx src/lib/image-tool/__tests__/use-image-tool-submission.test.tsx`：9 项通过。
- web 生产构建通过，保留既有第三方 use-client/chunk 提示，没有修改依赖。
- 首次使用 `pnpm ... test -- ...` 时参数没有过滤测试，额外执行了前端测试：728 通过、1 失败。失败是 `src/pages/integrations/__tests__/feishu-panel.test.tsx:155` 的“文档读取”选项未找到，与本次文件无引用关系；未修改该模块，也未重复全量回归。

页面测试已随用户布局纠正更新：分类/类型/搜索交集、分类切换清除旧类型、筛选不选择模板、参数区始终挂载、选择后广场不隐藏、同模板同修订不重置设置、取消切换保护原草稿、未选模板保持单张、历史列表切换不卸载左侧面板。纠正后两份页面测试共7项通过，Oxlint/Oxfmt、tsc与web生产构建通过；没有重复全量回归。

## 上一版正式路由浏览器记录（中间阶段已按用户纠正移除）

使用现有本地服务 3032 与正常已登录会话；没有鉴权绕过。

- 电商分类出现六种类型筛选；商品套图筛选后仅显示后台发布的组图模板。
- 尝试使用不同模板时出现重置类型配置的确认，Escape 取消后原草稿不变。
- “继续编辑”读取原场景创作：参考图、原模型、空提示词、张数和 V1 成品正常；返回广场仍保留商品套图筛选。
- 刷新正常路由后仍先进入广场，并提供继续编辑。我的创作中原 V1 可见，旧记录入口仍读取原四项任务（含真实失败状态）。没有新增生成任务或修改历史。
- 桌面 1440×1024 四列封面；移动 390×844 单列，搜索与自由创作同一行，分类与类型自然换行；移动 innerWidth/scrollWidth 均为 390，输入字号 14px。
- 键盘聚焦模板封面显示“使用”和可辨焦点；进入编辑器后焦点进入参数区域。窗口尺寸临时覆盖已恢复。
- 开发期间子组件先热更新、父组件尚未传入新 search 属性时出现一次 trim 错误；调用方完成后正式刷新与操作没有新增应用 console error。日志中保留旧的热更新记录，不把它称为整个会话零错误。

截图：`output/template-gallery-desktop.jpg`、`output/template-gallery-mobile.jpg`；设计与实现全图及控件对照为 `template-gallery-compare.jpg`、`template-gallery-compare-controls.jpg`。图片均忽略于 Git，设计差异见根目录 `design-qa.md` 最新一节。

浏览器只验收导航、已有草稿与历史读取；没有点生成按钮，不声称真实供应商出图通过。业务持久化未变，本轮不重复数据库/队列回归。实体触屏与完整读屏器会话未验收。

## 固定左右布局复核

以用户最新要求覆盖先前全宽图库图稿：左侧336px参数区始终显示，右侧保留广场和分类/类型筛选。筛选后量测参数区仍336px、广场可见、继续编辑入口数为0。新创作的空输入沿用原 free-v1/count=1；不重置已恢复的真实草稿。套图/详情页的图片结构在对应类型下默认展开。

浏览器实测桌面左右布局、现有海报草稿1张、右侧电商筛选同时可见。未更换用户当前模板或生成任务。移动端390×844改为上下排列，参数区最多55vh独立滚动，头部新建使用32px以上图标入口。实际截图 `output/template-gallery-split-desktop.jpg`、`output/template-gallery-split-mobile.jpg`。默认单张、选模板原地更新、保留同一面板与右侧图库由4项页面测试验证。原版本、旧记录和后端持久化链路未修改。

## 移除重复类型分组（用户最新纠正）

电商分类下每张模板卡片直接对应功能配置，删除第二排类型筛选与仅用于该筛选的前端映射，不合并或删除后台模板。分类、搜索、卡片选中和固定左右布局保留。更新后两份页面测试及模板变量测试共13项通过，Oxfmt/Oxlint和web类型检查通过；属于前端筛选移除，不重跑全量测试、生产构建或数据库验证。

正式已登录路由实测：电商分类直接显示五项原模板卡片，没有类型分组；空白自由创作点击产品换色卡片，左侧直接显示目标颜色和换色部位，右侧全部卡片保持可见。验收后恢复原自由创作、Nano Banana2.1、1张、空提示词和空参考图，没有提交生成任务。证据 `output/template-gallery-direct-recolor.jpg`、`output/template-gallery-direct-desktop.jpg`。

## Beui 确认替换原生 confirm

模板、新建、打开创作、切换版本、重读版本、重读草稿和站内离开全部使用现有 Beui Dialog/Button 的共享确认组合。没有第三方依赖变化，没有删除保护条件，未改后台、草稿持久化或生成行为。

页面流程7项、图库3项测试通过；新增取消不改输入、确认才执行、重复确认仅执行一次、Escape与焦点归还、卸载取消待决请求覆盖。焦点测试先关闭再等待退出动画和Radix归还焦点的计时器，不在同一次act中延迟提交。Oxfmt、Oxlint、web类型检查、web生产构建通过。相关7处window.confirm静态搜索为空。

正式路由截图 `output/template-gallery-beui-confirm.jpg` 显示中性深色Beui弹层：默认焦点取消，标题与说明关联，层级高于参数菜单。独立正常登录页面实测取消后仍为产品换色配置、焦点回到自由创作按钮；确认后才恢复自由创作、原Nano Banana2.1、1张和空提示词/参考图。没有点击生成。用户原标签已进入画布，余下验收改用独立标签完成，没有导航或修改画布。

浏览器刷新/关闭标签的beforeunload保护仍由浏览器控制，站内导航改用异步Beui确认；没有试图绕过浏览器限制。本轮不涉及其他模块的原生确认。
