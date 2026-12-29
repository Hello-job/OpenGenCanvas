# 脚本节点验收（2026-11-01）

## 静态检查、测试与构建

- `pnpm contracts` 同步 OpenAPI TypeScript；`pnpm format`、`pnpm check` 通过。前端 84 个测试文件、405 项测试通过；Agent runtime 测试及两个应用生产构建通过。
- `go test ./...`、`go vet ./...` 通过；未配置测试数据库时普通 Go 全套的集成测试按既有约定跳过。下面的脚本集成独立运行了真实数据库。
- 新前端规则测试覆盖双轨字段合成、空镜头、资产替换失效、复制重映射、AI 请求身份清除、拆分参考、只读阻断、撤销原子性、授权素材元数据合并、CSV 和 AI 输出校验。Hook 测试覆盖不自动 POST、丢失响应复用同请求体、明确拒绝恢复、预览不改输入、新编辑/只读不被 AI 覆盖。
- 既有 `save-controller` 测试继续验证在途编辑、未知回执及刷新边界；新增元数据合并保持输入与历史不变，不重建删除节点。

## 真实 PostgreSQL 与正式 HTTP

在随机命名的独立 `opengencanvas_auth_test_*` PostgreSQL 数据库中执行 `TestScriptNodesIntegration -race`；结束删除数据库。通过：

- Goose 00034 与重复迁移、正式登录/路由保存和读取；完整脚本字段往返。
- 本账户图片归属、授权 `scriptAssets` 与引用索引替换；拒绝外账户素材和客户端只读投影。
- 非法镜头/资产/跨类型字段拒绝；强制索引写入失败时节点、revision、回执整体回滚。
- 同 requestId 幂等回执、异账户 404、陈旧 revision 409、旧租约代次 423。
- 删除图片节点保留脚本的历史素材引用；保存 AI 请求草稿不创建 Agent、图片或 River 任务。

日志为忽略目录 `.runtime/libtv-script-20261101/script-database.log`。数据库验证不依赖浏览器模拟保存响应。

## 浏览器

使用隔离数据库、正式 Go router/API（3141）和正式前端路由（3142），正规登录，无鉴权绕过。使用真实 PNG 磁盘素材与公开模型模板，没有启动媒体生成队列或调用外网供应商。

- 打开全屏脚本；修改镜头、风格和对白，添加第二镜头；新增场景资产并绑定已授权图片，逐镜头选择资产。
- 本地合成图片/视频两套提示词；两轨文本均包含时长、运镜、对白与声音，按不同顺序投影。修改光影后输出立即禁用；重新合成恢复。
- 分别创建两个图片、两个视频节点，六条参考边与正确素材 ID 经正式 batch 保存；没有提交付费请求。
- 关闭、刷新、重新打开后镜头、资产缩略图、引用和提示词恢复；复制回执的同页授权元数据合并另由规则测试验证。
- 桌面 1920×902：页面宽度 1920、全屏 Dialog 宽度 1920；390×844：页面宽度 390、Dialog 0..390，无页面水平溢出。表格内容在自身横向滚动。可见普通按钮点击区域至少 32×32；文字为 14px。文本聚焦 `outline-style:none`、无 box-shadow，使用轻微边框。
- 方向键可以切换三个步骤；窄屏生成按钮全部处于 Dialog 范围内。现有 Beui/Radix 保持焦点和减少动画支持。
- 截图：`.runtime/libtv-script-20261101/script-desktop.jpg`、`script-assets.jpg`、`script-mobile.jpg`。独立复核结论为 ship；保持既有中性深色系统，没有新增主题 token 或组件依赖。

本次浏览器没有模拟断网和接管；这些边界由既有保存测试及本次真实 PostgreSQL 代次/事务用例覆盖。AI 生命周期使用模拟 API 单元测试；未声称真实文本供应商、真实图片/视频付费生成或完整上游队列验证通过。

## 本地运行版本

完整检查通过后，确认本地 Agent、媒体和 River 活跃任务均为 0，备份开发数据库，执行 Goose 00034，并使用新编译的 API 替换旧本地进程。8088 的健康及数据库 readiness 均通过；保留原 PUBLIC_URL、运行时、存储和配置。当前 3030 画布添加节点菜单已出现「脚本」。备份与迁移日志留在 `.runtime/libtv-script-20261101/`；没有提交仓库改动。

## 源码业务补齐与增量验收

- 发布 JavaScript 的脚本桥、parser、轨道状态/持久批次、引用编译、资产与媒体组、公共 API/商业处理已按模块与原 offset 记录在 源码与业务分析；REA 完整证据和原 SHA256 保存在忽略研究目录。大图资源限制、动态语义未知、服务器闭源边界单独说明。
- `mode?: full|assets|prompts` 与 prompts 的 `shotIds` 同步 OpenAPI/生成类型。Go 单测和真实 PostgreSQL + race 覆盖三模式往返、幂等回执、目标唯一性/当前脚本归属、显式空目标/不合法模式拒绝与事务回滚。日志 `script-modes-database.log`。
- 前端新增资产合并保持用户描述/图绑定/镜头身份、指定目标双轨重算部分失败保留旧文、每轨名称/UUID引用、共用图片去重与实际序号、带引号对白不替换、模型读取失败即使有旧缓存仍不允许新提交、应用目标提示词时其他共享换图镜头保持待更新等规则测试。Hook 另验证模式/目标在提交前保存、恢复原请求不会切换模式、预览不写入、明确应用才更新目标镜头。
- 最终 `pnpm format`、`pnpm check` 通过：84 个前端测试文件、405 项测试，Agent runtime 9 项，正式生产构建。Go 全套 test/vet 与数据库 + race 由独立验证运行完成。构建有既有 Framer Motion/Radix 的 module-level `use client` 提示，退出码为0。
- 第二次隔离正式 HTTP/浏览器验收使用新建随机数据库：文本提取入口、1–20目标选择、空选择禁用、本地双轨字段投影、只创建视频草稿、关闭/刷新恢复。已从真实 `canvas_nodes` 读取到 `[image 1]` 文本与对应 PromptPart 节点身份；Agent、媒体、River 任务数均为0。记录 `deep-browser-database.jsonl`；数据库与测试服务已清理。
- 该隔离 fixture 未注册 Agent catalog，专门核对了模型读取错误与禁用提交；真实 AI 输出解析/应用走模拟服务测试，没有宣称真实文本供应商、付费图片/视频通过。fixture 的其他画布操作接口未全部注册，其读取告警不作为脚本任务通过依据。
- 新截图 `script-deep-desktop.jpg` / `script-deep-mobile.jpg`；1920/390px 页面和 Dialog 宽度一致，表格自身滚动，无页面横向溢出。按钮保持现有32px以上，复选框采用现有带标签的控件。
- 本地新版 API 已替换，使用根 `.env`、原工作目录和媒体目录、Makefile 的 Agent runtime 路径，healthz 与数据库 readiness 通过。更新前活跃 Agent/媒体/River任务均为0；没有新增迁移。旧进程退出等待首次设得过短，产生短暂中断，随后恢复；未改用户画布数据或清理其草稿。

## 服务端任务闭环补齐

此前“落地”表述范围过大：Go 已有结构/归属/保存校验，但任务提示构建、AI结果解析/合并和应用的旧输入检查仍主要在前端。现在新协议2已将这些规则接入 Go。

- `Service.Accept` 在同一个 PostgreSQL/River 接收事务内锁定已保存画布，核对 owner、lease、canvas revision、script revision、待提交 request/model/mode/targets，构造提示并将完整输入冻结到加密 `snapshot.script`。客户端自由提示、parts、skills、session和媒体授权不能与脚本任务一起提交。
- 接受后以稳定 requestId 恢复原任务，模型/模式/目标/脚本身份改变会409；租约和画布版本属于首次接收的授权上下文，恢复时不以它们生成新任务。请求原文和图片URL不进入新协议的浏览器草稿。
- Go 对完整生成、文本资产提取、指定镜头双轨结果执行解析和合并：拒绝未知/重复ID、悬空引用、越界字段，新增实体身份在同运行的预览和应用间保持稳定；保留用户描述/绑定与部分失败的旧提示。
- `script-preview` 为只读接口；`CanvasBatch.scriptApply` 在原画布行锁和保存事务中重新解析归属运行，核对完整冻结脚本、当前参考图片与客户端提交的标准结果。结果篡改、节点删除或新输入不能通过应用，应用不增加生成任务。节点、引用、revision和回执仍原子保存。
- Go 单测覆盖合并、部分失败、稳定身份、安全输入投影、恢复身份与共享换图失效。新增 `TestScriptTasksIntegration -race` 在随机隔离真实 PostgreSQL 中通过：三种模式的正式 HTTP 接收/预览/应用、401/404/423/409、队列插入故障回滚、结果篡改拒绝、回执插入故障回滚、相同保存请求幂等、较新脚本阻断旧结果。任务与 River 作业数量一致，未创建媒体任务。
- 正式浏览器路由（3142）及正式 Go 路由（3141）使用正规测试账户登录；从后端已完成的测试任务获取预览、应用资产合并、关闭刷新后新增“手提箱”仍在，原“旅人”描述保持“旧外套”。真实数据库读回 canvasRevision=9、scriptRevision=8、pendingDraft=false、3个资产、媒体任务=0。截图 `libtv-script-backend-20261101/backend-application.jpg`，数据库读回 `browser-stored.json`；隔离服务及数据库已清理。
- 该测试模拟的是模型完成输出，Agent接收、加密快照、River插入、结果解析和画布保存均走正式实现。没有启动测试队列消费者去调用供应商，不声称真实模型质量、完整供应商执行或付费生成通过。日志目录 `.runtime/libtv-script-backend-20261101/`。

新版本地 API 已使用原环境与运行目录替换，更新前活跃 Agent/媒体/River 作业均为0，healthz=ok、system/status=ready；临时环境恢复文件已删除。

## 2026-11-02：发布源码完整前端流程与生成分镜

源码依据及可达性已重新逐项记录在完整流程，分别列出截图V1与V2工作区，不把未渲染的识别按钮当作已观察入口。新增公开lazy包仅下载并作inert AST分析，原SHA256、模块函数、offset与原/派生文件关系保留在忽略目录`.runtime/libtv-script-frontend-20261102/`。未请求LibTV收费生成，也没有绕过积分/登录权限。

### 实现与规则验证

- V1正常表格/创意视图、顶部重新生成/生成分镜/CSV、勾选状态与底部模型/风格/参数/已选/箭头；全屏字段/筛选、正文全文编辑及镜头追加/复制/删除/重排。筛选、勾选与输出使用同一组稳定镜头ID，0选禁用，不复制原站空选回退全部的疑点。
- 三个模板先创建真实上游节点和有序连线；text/image/video可连入script，script输出仍拒绝。引用支持新增、移除、重排与光标处@。文本投影单独冻结；图片/视频理解未接入时禁止最终提交，普通保存不创建任务。
- 资产五态批量弹层、当前画布/历史图库/本地上传绑定、双轨状态、局部失效、选定镜头本地覆盖确认/受保护撤销；成功Agent结果自动经标准预览和scriptApply消费，有新编辑/只读则保留。自动消费测试覆盖提交尚忙的完成竞态、仅消费一次和晚到编辑。
- 正式图片/视频子节点与来源组、稳定itemIds/sequence、跳过已完成/活动/未知请求；图组转视频按当前镜头ID匹配真实首帧，拒旧组、不支持单图/强制视频输入的模型，不因无用资产长描述误拒。5项新视频用例用正式imageInput验证唯一真实首帧与逐镜时长。
- OpenAPI和生成类型同步；Go新增视图/轨道状态/组来源校验。真实随机隔离PostgreSQL + race验证展示字段/状态往返、纯视图更新不改语义revision、组来源历史/原子回滚，以及输入边归属/租约/原子保存、冻结文本、上游变化409和媒体理解拒绝。日志为group-source-database.log与script-inputs-database.log。原脚本任务接收/结果应用的完整事务验证仍沿用上一节测试。

### 正式路由浏览器验收

使用两次全新隔离数据库、正常账户、正式Go API 3141与Start 3142；测试图片为准备的PNG，没有运行付费队列消费者。

1. 四镜头表格全文修改并Enter提交，添加“画面包含月光”筛选，表内仅余镜头1/3；进入生成分镜显示2/2，取消全选后箭头禁用，只选镜头3则仅建一个图片节点和一成员正式分镜组。关闭/刷新后文字、筛选和组恢复。真实库读回canvasRevision=15、groupSizes=[1]、15个回执、mediaTasks=0、riverJobs=0，见browser-stored.json。
2. 资产页打开真实图库，更换旅人参考图；进入提示词页进行本地覆盖确认、检查包含角色/景别/时长/光影/声音的结果，再撤销。模板页分别创建故事、视频、双角色节点；重排角色2到第一位并在文本开头插入@，刷新后顺序与要求保留。真实库读回4个脚本、4条输入边，角色顺序[角色2,角色1]，Agent/媒体/River均为0，见browser-inputs-stored.json。
3. 创意视图可达，单镜头3弹层正确显示镜号与字段标签3，未显示无效的单镜头复制/删除控件。CSV通过真实按钮下载；浏览器download-event等待未返回，但核对本次新下载的脚本.csv包含测试镜头及双轨，副本browser-script.csv保留研究目录。
4. 390×844全屏Dialog边界为left=0,width=390，document.scrollWidth=390；表格在内部横向滚动。字段/筛选按钮、生成入口和底部镜头操作可见；筛选弹层Escape关闭。恢复原视口。桌面生成器、窄屏截图分别为browser-generator.png和browser-mobile.png。

隔离fixture未注册全平台操作目录/Agent模型目录，页面存在这些目录读取失败提示；只在该正常认证测试服务缺失目录路由，不是生产鉴权绕过。模板最终生成受模型不可用/媒体理解未接入明确限制。没有声称该fixture验证真实文本供应商、图片/视频付费出图、视频理解、图库上传端到端或媒体ZIP。完整版本激活/源站每轨bundle/角色复杂编辑仍按流程文档差距表记录。

最终pnpm format、pnpm check通过：90个Web文件、436项测试，Agent runtime 9项，lint/tsc和生产构建通过；Go全套test/vet通过。构建仍有现有依赖module-level use-client提示，退出码0。日志在本轮研究目录。

本地8088更新前Agent/媒体/River活跃任务均为0；用原环境、工作目录和存储替换新编译API，readiness通过，恢复环境临时文件已删除。无新增迁移；未提交Git。两个临时浏览器fixture、Web服务和随机数据库均已清理，用户3030服务保留。

## 前端剩余缺口补齐（2026-11-02）

本节覆盖本轮新增功能，更新上一节的版本、完整字段、配置和批量合成差距；完整来源和仍未接入部分以对照表为准。保留V1生成分镜底栏与V2资产/提示词工作区的明确融合，不声称原站两套节点或其私有后端完全等价。

### 实现与测试

- `scriptView.generator`正式保存文本/图/视频模型修订、参数、风格、输入面板展开/高度、逐镜时长/图源；面板切换或刷新不重置。读取失败、只读、配置修订失效有明确状态；等待保存后重新核对输入和模型，避免用过期选择建组。
- 镜头补齐情绪、独立参考帧、结构对白/旁白与真实角色ID、BGM/SFX、每镜角色描述/图片覆盖及五种行颜色。表格、创意、单镜、提示词编译、CSV、标准AI结果与Go校验同步。图片override缺键继承、null清空、有值固定素材，不跟随来源节点重跑。
- 资产改名草稿/关联文字影响预览/确认取消、删除保留文字或清引用、@引用编辑、独立参考图与上传/拖入走现有授权素材接口。迟到响应核对原绑定，未保存草稿或冲突不静默关闭。
- 图片/视频真实版本归档、独立当前选择、时间/预览/定位/下载与用于视频；`outputBindings`独立保存，组删除或成员移出不丢失晚到结果归属。原站完整版本生产者仍未恢复，本项目以真实素材ID自行实现。
- 逐镜时长/历史图源、模型参考图容量/参数规则预检、结构输入与合成提示词两种路径、过期提示词确认及全局资产就绪规则。创建组和实际执行分开；固定首帧为正式资源节点和真实输入边。
- 每轨500ms草稿、IME/失焦/关闭flush、同轨冲突保护、覆盖确认与20秒受保护撤销。智能合成最多100镜头，按20串行分片，计划/请求身份持久化；刷新不自动POST，未知响应/应用失败/部分返回暂停。测试覆盖41镜头20/20/1、接收与应用丢响应、暂停在途、编辑冲突、明确拒绝与未知身份移除；部分有效结果区分已应用批次和可用镜头，主动继续不重发遗漏项。
- 新增真实PostgreSQL/race测试覆盖全部字段及配置/版本/逐镜覆盖/行色/输出映射往返、授权的图片/视频引用索引、跨账户拒绝、强制事务回滚、幂等回执、revision/lease保护、保存不创建任务。批结果与当前片applied标记同事务；不允许夹带其他配置、任务ID、模型修订或状态修改。标准AI解析测试验证对白身份以及新增声音字段。

### 正式路由验收

使用隔离PostgreSQL、正常测试账户、Go API 3141与Start 3142，使用已归档测试图片，不调用真实供应商。早期fixture遇Go test默认10分钟超时，清理后将验收启动器设为35分钟并重新完成保存、刷新和数据库读回；不以中断会话的浏览器恢复缓存作为持久化证据。

1. 全屏镜头编辑情绪和结构对白、选择说话人、行色；每镜角色描述/图片修改不影响其他镜头。资产改名时关闭被未保存草稿阻止，影响预览列出关联文本，确认后同步名称和文本。
2. 单镜图片版本1/2切换当前，点击“用于视频”带入对应图源。逐镜设6秒、模型比例设9:16、视觉风格设“黑白电影，柔和侧光”，创建仅一个镜头的视频组。正式节点的prompt含情绪、BGM/SFX、视觉风格和6秒，generation.duration=6/ratio=9:16，首帧与sourceImageVersionIds固定到所选版本。
3. 刷新后再次打开单镜和逐镜选项，字段、当前版本、图源、6秒、9:16和风格恢复。数据库直接读回canvasRevision=14、saveReceipts=14、两个真实历史图片版本及一个视频草稿组；Agent/media/River任务均为0。证据为`.runtime/libtv-script-frontend-20261102/gaps-browser-stored.json`、`gaps-browser-versions-restored.png`与`gaps-browser-output-restored.png`。
4. Escape只关闭参数/风格/逐镜Popover而保留生成底栏；键盘Enter可打开单镜。修复Motion合成pointer事件冒泡引起的React Flow捕获释放错误；刷新后的新验收会话未出现该异常。

fixture仍未注册全平台操作目录，存在该目录读取失败提示；这不是生产鉴权绕过。本轮未执行真实文本/图片/视频付费供应商、音视频理解、语音/翻译、图库上传端到端或ZIP压缩全链验收。原站个人素材库、confidence/compliance服务、LoRA/相机目录、费用估算与持久DAG仍明确未接入，不能作为完成功能。

最终`pnpm format`、`pnpm check`通过：101个Web测试文件、497条测试，Agent runtime 9条，以及格式、lint、类型和生产构建；Go全套test/vet与独立真实PostgreSQL/race通过。日志为`gaps-check.log`、`gaps-go-all.log`、`gaps-go-vet.log`、`gaps-database.log`；构建保留已有依赖use-client提示。临时浏览器服务、Web服务及隔离数据库已清理。8088在确认活跃Agent/媒体/River均为0后使用原环境/存储更新并通过readiness，临时环境文件已删除；3030保留。无新增迁移，未提交Git。

### 输入面板截图修正（2026-11-02）

按用户图2重排引用缩略块、右上展开、正文与底部LLM/发送，移除底部叉号及多余常驻说明，新模板保持输入空白。脚本读取`GET /api/v1/agent/models?scope=script`，使用后台全部已启用LLM配置；普通Agent保持既有DeepSeek筛选。OpenAPI/生成类型同步。真实隔离PostgreSQL测试验证认证、非法scope、两种兼容profile可见、禁用模型隐藏、普通Agent不被改变、连接和密钥不外泄，日志panel-models-database.log。

正式浏览器路径验证故事模板、空白提示词、文本缩略块预览、添加/移除图片引用、引用菜单、Escape仅关闭菜单，以及两种LLM出现在模型下拉；后台同时存在图片/视频模型，脚本下拉未混入媒体模型。390px视口重新展开后面板left=12,width=366,scrollWidth=364,bottom=716，无正文溢出，且位于底部工具栏上方；桌面与窄屏截图为panel-desktop.png、panel-mobile.png。测试服务有真实模型目录而无执行队列，未做付费生成。pnpm format/check及Go test/vet通过；101个Web文件497项测试、runtime9项。本地API更新且readiness200，临时浏览器服务与隔离数据库清理。

### 外部标题、图标空状态与模型图标（2026-11-02）

AGENTS增加禁止辅助文字、节点外部标题/图标空状态和公共模型映射规则。脚本节点现在复用其他节点的外部可重命名标题，空状态只有14px图标；点击打开编写、故事/视频/角色模板和手动编辑菜单，不丢入口。真实隔离浏览器验收菜单、故事模板、菜单自动关闭及底部生成器，生成器自动取景包含外部标题，标题不再与左上导航重叠。

25个本地品牌SVG通过公共ModelIcon供LLM/图片/视频/音频选择器及Agent媒体菜单使用。映射测试遍历全部已收录模型目录，验证资源存在、稳定family key优先、未知模型安全兜底；浏览器验证OpenAI/DeepSeek菜单图标加载且宽14px，切换后当前值同步。390px视口生成器left=12,width=366,scrollWidth=364,bottom=714。截图在`.runtime/model-icons/script-node.png`、`model-menu.png`和`mobile.png`。

`pnpm format`、`pnpm check`通过，102个Web测试文件500项测试及runtime9项、类型/lint/生产构建。没有改API、保存和权限合同，未触发付费生成；测试浏览器、服务和隔离库清理。本地3030开发服务保留，刷新即可加载更新。静态图标来源/固定版本/MIT许可证及哈希见UI组件记录。

### Gemini原生视频、音轨与来源时间（2026-11-02）

实现范围：脚本新视频输入默认走APIMart `/v1beta/models/{id}:generateContent`；原视频容器保持画面和音轨，≤16MiB内联，较大视频使用run/asset绑定且24小时失效的HTTPS地址（每段≤256MiB、最多2段）。支持混合图片、声音/结构对白/背景音乐/拟音和来源节点/起止秒数。后台原生协议、视频能力和数量限制经过正式保存、重新读取确认；保存不发起供应商请求。临时URL及原视频字节不进入浏览器或Pi持久化。抽帧保留为显式备用，不自动重试或切换。

真实PostgreSQL与`-race`集成测试通过：正式Go接受事务、River、Node runtime、Go Worker、预览和画布batch应用，分别覆盖原生内联MP4、原生大文件受限读取、显式8帧视觉备用。测试上游模拟HTTP，不是APIMart付费调用；断言原视频与含AAC音轨文件逐字节相同，图片仍为真实JPEG，Bearer/path/请求格式正确。覆盖模型能力、账户归属、素材串换、过期token、原请求幂等、引用变化冲突、音轨字段/时间持久化以及未知响应仅发送一次POST。损坏抽帧输入在上游POST前失败。日志`.runtime/script-media-TestScriptTasksIntegration.log`（3个子场景）、`script-media-TestScriptInputReferencesIntegration.log`。

隔离数据库与正式画布浏览器验收：引用含AAC的2秒H264视频和图片，默认原生/Gemini，主动生成经真实队列/runtime、模拟native上游返回脚本。来源0.000–2.000秒、音效及对白经正式保存并刷新后保留；在对白编辑器确认内容。手动选择抽帧后GPT/Gemini按图片预算出现，再恢复原生，真实数据库读回generatorMode=native、任务succeeded、模型POST仅1次、媒体生成任务0。截图`.runtime/native-video-result.png`、`native-video-panel.png`。实际后台Gemini配置通过新API保存并重新打开确认原生协议、图片16/视频2；截图`native-gemini-config.png`。

最终`pnpm format`、`pnpm check`通过：104个Web测试文件525项、runtime9项、lint、类型与生产构建；Go全套test/vet通过。日志`.runtime/native-final-check.log`、`native-final-go-test.log`、`native-final-go-vet.log`。构建保留既有WASM模块回退及依赖use-client提示。8088在活跃Agent/媒体/River均为0时沿用原环境更新并通过readiness，3030保留；没有修改鉴权规则或运行迁移。

经用户明确批准后完成一次真实APIMart验证：`gemini-4-argon`的`generateContent`返回HTTP200、finishReason=STOP。发送2秒H264+AAC合成MP4，模型输入没有告知声音种类；实际结果识别彩条与动态几何测试画面，以及“持续的单一频率正弦波蜂鸣测试音”，无对白时保留空白。返回4镜头，来源区间分别为0–0.5、0.5–1、1–1.5、1.5–2秒；生成镜头时长独立保留，不混作来源片段长度。实际usageMetadata为输入931、输出748、总计1679 tokens，4096输出上限内完成。

本次通过正式HTTP接受、River Worker、Node runtime、Go native dispatch、真实APIMart、script-preview、画布batch保存和数据库重新读取，保存后画布revision=2。`-race`测试通过（28.34秒），请求守卫记录仅1次计费POST，无重试、无抽帧、无第二次推理。原生产数据库仅用于读取已启用连接和配置，测试数据/队列/素材在独立数据库及临时目录中；凭据仅通过内存交付，并使用随机密钥加密测试快照。测试结束清理隔离数据库，实际3030/8088服务保留。本次没有语音对白素材，不能据此声称已测过对白转写、长视频或大文件真实交付；这些业务路径的自动化验证与本次真实短视频验证分别记录。

付费测试入口为`internal/httpapi/__test__/gemini_native_provider_integration_test.go`。普通测试默认跳过，只有明确的单次审批环境值及独立测试库允许运行；供应商POST前创建并fsync独占回执文件，回执已存在时拒绝再次运行，响应未知也不会重发。去除thought文本后的真实响应、usage、正式预览、运行状态和回执保存在忽略目录`.runtime/native-provider-20261102/`，包括`provider-status.json`、`script-preview.json`、`run-status.json`、`one-post.json`与`test.log`，不包含密钥或请求头。
