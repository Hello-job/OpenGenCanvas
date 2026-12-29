# 创作技能（网页端启用 182 项）

## 分发与来源

本版保留 191 项目录记录，默认启用 182 项。原有停用项保持停用。对应包的许可、作者和来源记录随源码保留。导入清单内有本地修订的文件同时记录上游摘要与分发版本的摘要，调整仅涉及文档中个人目录的示例路径和外部链接的访问参数。详见[第三方声明](../THIRD_PARTY_NOTICES.md)。

## OpenGenCanvas Agent 展示与来源（2026-12-21）

[网页适配](../apps/server/internal/agent/skills/web_brand.go)只处理指定技能入口、执行指南、动效示例和默认落版。原始导入包的来源清单和作者信息保留。运行前先生成适配后的入口和归档，再计算任务使用的技能修订。品牌识别技能保留原始参考，同时在归档内提供 `references/opengencanvas/` 下的执行版指南和评估表。

平台名称使用 OpenGenCanvas，助手名称使用 OpenGenCanvas Agent。真实型号保留在模型目录、用户选择与生成记录中。技能 ID、已保存的运行快照、用户输入和模型配置不变。旧客户端专用技能继续停用。验证范围及既有失败见品牌验收。

## 技能选模（2026-12-21）

技能名称、入口指令、随包参考和示例通过[选模适配](../apps/server/internal/agent/skills/web_models.go)去掉固定型号推荐、预设品牌二选一和自动换模要求。旧版技能 ID 和上游来源仍可追溯。提示词专家沿用旧 ID，显示为「视频提示词专家」。只要求写提示词时不派发生成。

- 用户选择图片或视频模型后，只能在相应选择范围内执行。已锁定的图片比例、分辨率随任务冻结。选择失效或没有兼容项时说明原因，不能自行换模型。
- 普通创作技能未指定某类图片或视频模型时，服务端按当前账号读取已发布、启用且可执行的候选。通过 `list_available_models` 按类型、参考素材数量与参数组合查询。多个候选且工具未指定 ID 时，服务端按目录顺序取首个满足本次输入和参数的候选，再复核版本和执行配置。
- 显式空数组关闭该类生成，旧版单选仍有效。音频需明确选择。外部客户端、已有结果续作和固定画布计划不扩充候选。自动候选只属于本轮，不写入后续会话偏好。询问模式仍等待审批，自动模式仍受预算和任务上限约束。

## 包装系列与 IP 系列（2026-12-10）

工作台、探索、Agent 技能选择器和后台管理共用两个系列名称。原品牌包装保留分类值 `packaging` 和已有四项，新增「包装全流程设计」。`ip` 收录「品牌 IP 全套设计」及 12 个可单独使用的专项，含 IP 系列包装设计。管理端仍可调整分类。

IP 系列来自 12 月 2 日整理的品牌 IP 技能包，专项改编自 [brand-ip-kit-skills](https://github.com/xianyu110/brand-ip-kit-skills)，各包保留 MIT 许可。全套入口通过目录中的 `guides` 清单把专项说明、许可和离线辅助脚本一起打入运行快照。专项变化会更新全套版本，已受理任务继续读原版本。出图使用 OpenGenCanvas 的模型、审批和队列，未接入原仓库的外部生成脚本。

包装全流程来自 12 月 10 日整理的 `packaging-workflow`，附九种结构和从照片到成品的说明。尺寸假设需要标注，送印前仍需核对实测数据和印厂模板。没有安装 Pacxio 或接入印厂服务。封面使用此前竹虎俱乐部和 MORNLINE 示例的网页缩略图。

### 验收与启用

- 静态检查通过前后台类型检查、改动的前端文件格式与 Lint、技能包 Go vet。前后台生产构建和 Go 服务构建通过。
- Go 测试核对 12 份专项说明与各独立入口一致、拆图脚本和两份包装参考可读。Agent 包通过。技能包中旧的国内资源完整性测试仍失败，改动前同样报 `mm-editable-product-motion-films/references/vendor-manifest.json` 与清单不符。
- 隔离 PostgreSQL 验证迁移、管理端保存及前台读取分类。Chrome 从工作台核对 13 项和 5 项，通过桌面和 390px 对话入口提交。真实 River 队列配合模拟上游调用 `read_skill_file`，分别读到表情包说明及包装实例。未做付费出图或实际印刷验收。本机记录在 `.runtime/series/`。
- 正常部署按顺序执行迁移 159 并重建前后台、API 和 Worker。本机初次接入时在迁移 157 上提前应用分类约束，后续已按顺序升级至 159 并启用完整构建。未部署线上。

## 品牌 IP 全套的结束检查

2026-12-10，H1 / H2。画布中选中全套并要求生成一个小麋鹿 IP。旧运行只读取角色设定说明，调用一次图片生成，首图保存后模型结束，整轮记为成功。原始回执显示图片已归档且节点仍引用该素材。

新受理的全套任务默认把角色数量和交付范围分开。模型按需读取专项说明，用角色图延展，结束前调用 `check_ip_delivery`。全套逐项引用本会话的媒体请求、文件、草稿或当前画布的图片节点。服务端核对归属、可用记录和独立交付项的重复引用。配色与一致性可以共用设定板。此检查不能判断图片内容、角色相似程度或手册排版质量。

明确指定单项时引用用户限定范围的原话，纯咨询和受阻有独立分支。未核对便结束时，复用运行内完成检查和持久化反馈，最多纠正两次。仍缺项或明确受阻时标记未完成。媒体审批、任务预算、未知结果和画布保存规则继续生效。历史任务沿用冻结版本，已结束的任务不会自行发起新生成。

- 静态检查通过 Go vet、Web 类型检查和修改文案的格式及 Lint。Go 服务与 Web 生产构建通过。
- 隔离 PostgreSQL 的 `TestIPSuiteDatabase` 验证缺项、重复引用、跨会话拒绝、反馈幂等和纠正上限。Agent 和技能包回归通过，排除了上文记录的旧动效包完整性失败。
- `TestAgentImageAcceptanceHTTP/ip_suite` 通过正式 HTTP、Pi 和 River，模拟推理与图片供应商。首图后提前结束会触发第二项，持续缺项标记受阻。明确单张只提交一次。模拟首图及 11 份 SVG 测试文件均有回执后通过全套检查。未验证真实模型的设计质量，未调用付费生成，未重新执行原任务。
- 本机完整构建已在迁移 159 启用，API 和 Worker 已重启，经 3030 核对服务就绪和未完成提示。记录在 `.runtime/ip-completion/`。本次未复跑浏览器整套出图或部署线上。

## 包装产品视觉（2026-11-13）

新增独立技能 `packaging-product-visuals`，显示“包装产品视觉”，分类“品牌包装”；可搜索英文名称 Packaging Product Visuals。与完整品牌识别系统构建器分别保留，旧 `eachlabs-packaging-design-generation` 不重新启用。

来自 [feariangod/packaging-product-visuals](https://github.com/feariangod/packaging-product-visuals)，v0.2.0，Apache-2.0，固定修订 `cfded275a6f6b33c6c47b84eb90226acc07c1ee6`。完整 13 份上游技能文件及许可证进入运行冻结包，包内 `SOURCE.json` 记录来源与 SHA-256；没有导入示例图片。

中文入口映射现有问题卡、模型选择、媒体生成、会话文件、画布保存、视觉检查与离线脚本工具。保留产品定义、结构规格比较、字体系统、可比方向、身份锁定、精修和渠道组图流程；按用户已有决定续接，预算及审批沿用原执行合同。当前无外部检索能力，不能把离线资料或设计推断当作实时调研；可编辑母版仅在实际产出可编辑源文件时交付。

不改数据库结构、API、权限或 UI。Go 重建并重启后对新任务生效；历史任务继续读取其冻结版本。接入与本地验证见 [验收记录](verification/packaging-product-visuals.md)。

## 完整品牌识别系统构建器（2026-11-13）

新增独立技能 `brand-system-builder`，网页显示“完整品牌识别系统构建器”，分类为电商。
前台技能选择器与后台技能目录共用服务端注册表，无需新增页面或数据库字段。
入口为 `apps/server/internal/agent/skills/brand-system-builder/SKILL.md`。
来源是 Amir Mushich 的独立开源项目，并非 Rohan 在 Lovart 广场发布的内部技能。

完整上游正文、评估表与 CC BY 4.0 许可证随运行包保留，固定修订、哈希和改编说明见包内 `SOURCE.json`。
品牌简报、基准、规范、营销素材和包装概念使用现有会话、媒体及画布工具，沿用模型选择、审批、归属、归档和修订保护。
只有现有工具实际返回的素材与文件才算完成；不内置 Lovart 服务、账号或独立生图接口。
已有国内技能包及原始文件清单不变；历史包装技能入口保持停用。

注册表在 Go 编译时嵌入，重新构建并重启服务后生效；历史运行继续使用冻结版本。
本次未修改运行协议、权限或持久化行为。验证范围见
[品牌技能接入记录](verification/brand-system-builder.md)。

## 国内技能导入记录

2026-11-12 以 MiniMax Design 国内市场的 175 个包替换原 150 项。只使用国内包，不合并国际版。
新 ID 为 `mm-<source-name>`，中文标题/描述来自国内目录，分类映射到现有五类。旧展示覆盖不会套用到新 ID。
源文件位于 `apps/server/internal/agent/skills/<source-name>`；`provenance.json` 记录来源版本、2,833 个文件的字节数和 SHA-256。
原文、模板、字体、音频、图片及脚本全部保留，来源与许可证不改写。运行规则通过 common.md / compatibility.md 统一适配。

## 资料与大包

原限制只认五种文本扩展名，因此 55 个包不能直接加载；这不是缺少资料。现支持完整 ZIP 资源快照：
每包最多 2,048 文件、解压总量 64 MiB、单文件 48 MiB。路径须为规范相对路径，拒绝重复路径、软链接和越界。
`creative_skill_packages` 按 SHA-256 去重，运行加密快照只保存 digest，避免每轮复制最大约 45 MB 的包。
历史 gzip/JSON 内嵌快照仍可读取；包升级不改写已接受任务。备份数据库时须包含资源包表。

`read_skill_file`：目录分页上限 100；文本默认 8,000 / 最大 12,000 Unicode 字符，按 nextOffset 继续；
二进制只返回元数据、摘要和鉴权下载 URL。主入口超过 16 KiB 时按需完整读取 SKILL.md，资源不自动注入模型上下文。
下载 API 按运行所属用户校验，并强制 attachment + nosniff，HTML/SVG 不在应用同源内执行。

例如 `multilingual-hand-drawn-story-video/references/production-templates.md` 是制作模板，
`references/language-typography.md` 是多语言排版规则，`references/style-color.png` 是风格参考；
`retro-pixel-video/templates/arcade-navy/` 包含像素动画工程、配色、时间提示和字体处理；
`architecture-flythrough/scripts/validate_output.py` 提供视频参数与解码验证。
这些都已经随国内包迁入，无需另外寻找。每次创作需要的商品图、品牌标志、故事或音频由具体任务提供。

## 工具适配

- 原 question → request_user_input；原画布工具 → 本次授权的画布读写工具，沿用归属、revision 和保存确认。
- 图片/视频 → ogc_create_media / ogc_create_media_batch，使用本轮候选的真实模型 ID，遵循上述选模规则。
- 配音/音乐/音效 → ogc_create_media(kind=audio)，audioMode 来自模型。音频候选必须明确选择，恢复会话不自动启用。
  list_audio_voices 查询本人可用音色；音色克隆仍走产品原生音色库。审批、队列、归档、重复请求与未知结果规则保持一致。
- 草稿 → save_creative_draft；代码、HTML、SVG、字幕文本 → save_session_file；脚本输出 → execute_skill_script。
  输出保存到 agent_skill_outputs，受用户配额控制，有同一工具调用的幂等回执和用户鉴权下载。
  这些文件可作为后续脚本的同会话输入；下载文件不代表已自动插入画布。
- execute_skill_script 在无网络、无宿主机挂载、非 root、只读根文件系统的 Docker 容器运行。
  支持 Python/Node，FFmpeg/FFprobe、Chromium、Blender 后台命令；预置 NumPy、Pillow、SciPy、OpenCV 及
  three、puppeteer-core、playwright-core、d3、opentype.js、simplex-noise、topojson-client、p5、p5.brush 和字体包。
  JS 依赖版本按导入包声明固定，记录于 apps/skill-runtime/libraries/package-lock.json；实际运行回执记录镜像 digest。
  原包 /workspace/skill，文本输入 /workspace/files，所属媒体 /workspace/inputs，输出 /workspace/out。
  每次 150 秒脚本时限 / 180 秒外层截止、1 GiB 内存、2 CPU、256 进程、512 MiB 临时工作区、32 MiB/64 文件输出。
  结束或取消清理容器，不把凭据、任意服务器路径或网络权限交给原脚本。

## 配置与部署

`SKILL_SANDBOX_IMAGE`（服务器环境变量）默认 `opengencanvas-skill-runtime:local`；禁止以 `-` 开头或包含空白。
Docker 路径复用 `STUDIO_DOCKER_BIN`，默认 docker。镜像不存在时工具明确返回 skill_runtime_unavailable，不能回退到宿主机 Shell。
配置在服务启动时读取，改变需重启。镜像 tag 在每次作业开始解析为固定 digest；不在执行时拉取镜像。

```sh
docker build -t opengencanvas-skill-runtime:local apps/skill-runtime
make migrate
make api
```

迁移 `00062_creative_skill_packages.sql` 增加包表、输出表及 Agent 音频字段/种类。
回退旧代码前须保留数据库及迁移前源码备份；新运行引用新包，不能在仍需恢复任务时删除包表。

## 明确的执行边界

175 项原包均已迁入；网页端当前启用 166 项，不等于这些原平台流程全部完成端到端复现。
`design-photoshop`、`design-after-effects`、`touchdesigner-workflow`、`houdini-workflow` 的专用软件控制接口，
以及 `control-in-app-browser` 的原平台联网浏览器还没有对应连接器；不能以离线 Chromium 代替已登录浏览器。
离线 FFmpeg 支持技术检测、抽帧、剪辑与音轨处理。2026-11-13 新增离线 Whisper base 转写，以及抽帧送入已选视觉模型的链路；不提供说话人身份识别、人声分离或保证准确的歌词识别。
脚本若依赖未预装库、GPU、互联网、外部工程或超出限额，应明确报错/分段处理；不能报告已完成。
完整源文件可下载用于专用软件，相关能力在 skill_capabilities 与 compatibility.md 中明确约束。

## 验证

175 项目录加载与原始文件 SHA-256 一致性、大文件 Unicode 分页、二进制隔离、坏包/路径越界、旧快照兼容有专项测试。
真实隔离 PostgreSQL 验证 175 项运行接受/冻结/执行、鉴权下载、脚本输出保存/重试、跨账户与跨会话拒绝、
音频审批和入队幂等；音频后端使用模拟上游，不产生真实付费请求。
Docker 验证隔离、Python/FFmpeg，以及导入包视频验证脚本与模板渲染。详细执行结果见本次交付记录。

通用工具单次完整响应上限为 256 KiB，画布每页预算为 248 KiB（预留 8 KiB）；模型上下文窗口仍遵循模型配置。画布读取按节点数和完整工具响应的字节数共同分页；包含中文或大量生成配置时也必须跟随 nextOffset，直到 hasMore=false。单个节点或精确节点集合超限时返回可处理的 canvas_read_size_limit，不中断整轮。

每轮系统指令显式标识当前 Skill；切换技能后，历史对话中的文件路径不能沿用到新包。文件不存在时返回当前 Skill ID、所请求路径、可用文件与恢复提示；不会跨包读取或将找不到文件解释成资源被删除。历史失败记录仍保留，前端展示具体原因。
未选择 Skill 的运行不开放 read_skill_file；系统明确说明历史技能不自动绑定到当前轮次。

## 网页端目录筛选（2026-11-13）

按网页端产品范围，将以下 9 项从前台、后台可选目录和新任务接受入口停用。catalog.json 的 disabled 标记控制列表与 Resolve；disabledReason 记录原因。原文件和历史运行快照保留，不删除数据库记录。恢复时移除该条目的停用标记并重启服务。

- `design-photoshop`：依赖用户桌面 Photoshop 连接器与可编辑文档操作。
- `design-after-effects`：依赖用户桌面 After Effects 连接器与合成操作。
- `touchdesigner-workflow`：依赖桌面 TouchDesigner 实时工程连接器。
- `houdini-workflow`：依赖桌面 Houdini 工程连接器。
- `blender-workflow`：该工作流以读取/续改用户桌面 Blender 活场景和安装客户端连接器为入口。
- `control-in-app-browser`：依赖 MiniMax 客户端的持久登录态内置浏览器。
- `dreamina-cli`：依赖原客户端管理的即梦 CLI 与账号流程，网页端未接入。
- `design-libtv`：依赖原平台账号连接器和 LibTV 项目操作，网页端未接入。
- `skill-creator`：依赖原客户端本地技能目录、安装与市场管理流程。

保留 `blender-product-film`、`deepwhite-blender-previs` 和 `director-stage`：服务端 Blender 或网页导演台可承载相应路线，但保留不代表全部工作流已验收完成。资源完整性检查仍覆盖原 175 个包、2,833 个文件。

## 网页执行补充与交付状态（2026-11-13）

已检查启用的 166 个包、2,700 个源文件；主入口相对链接、Python 语法与外部依赖分类检查无未识别项。
这不代表 166 个创作流程都做过完整或真实付费验收。检查脚本：`scripts/audit-creative-skills.py`。

新增 `read_skill_output`（同会话文件列表、Unicode 分页与图片预览）、`inspect_skill_media`（元数据、图片预览和带时间戳的视频联系表）、`transcribe_skill_media`（离线 Whisper base 分窗转写）。
图像仅在服务端核对读取回执及用户/会话归属后注入视觉模型；ASR 默认每窗 30 秒、最大 60 秒，返回 SRT/JSON 和下一窗口位置。
技能源文件不变；`web-adaptations.json` 为 13 项添加网页执行约束，参与新运行的指令修订。

新镜像增加 Python Playwright、python-pptx、Skia、librosa、soundfile、pyloudnorm、pedalboard、matplotlib、PyYAML、imageio-ffmpeg 和 faster-whisper 等依赖。
Python 直接及间接版本在 `apps/skill-runtime/python/requirements.lock.txt` 固定；Whisper 权重锁定仓库提交及 SHA-256，在构建时下载，运行时保持离线。

本轮已通过：真实 Docker 的依赖导入、中文页面截图、PPTX、视频抽帧、英语样本 SRT；真实隔离 PostgreSQL 的输出保存/读取/权限与图像授权；Pi 图片标记传递测试；相关 Go 测试、Go lint、前端相关 lint、Agent runtime 类型检查和展示测试。
验证镜像为 `sha256:8504a52a5cbf13fdfa4437376810b14d73d6b4e82a5ccb6df1154800918314ab`。
后续锁文件及构建下载器调整后的最终镜像重建遇到 Hugging Face TLS EOF，未完成；本轮新增能力未重启部署至当前应用。交付的是源码和已完成验证记录，不是已部署的最终镜像。

仍有明确前提：声音设计缺供应商接口；音色克隆需原生音色库授权入口；导演台需目标节点专用会话；深度引导动画缺预装深度模型及联合参考输入适配。镜像也不内置 rembg/Kokoro，相关分支需透明素材、可用媒体模型或另外接入。

## 品牌主技能与风格包（2026-11-13）

`brand-system-builder` 采用一个主技能、六个可选风格包。`styles.json` 是风格 ID、规则路径、图片角色、SHA-256 和两张核心参考的权威清单；`references/styles` 保存设计规则，`assets/styles` 保存 24 张公开预览及来源记录。主技能的 CC BY 4.0 不扩展至这些第三方图片，来源与使用范围见包内 `assets/styles/SOURCES.json`。

默认不选风格；选择主技能后可在风格弹层选择或取消。合法 ID 只能来自当前技能的冻结版本；切换技能清除原风格。风格选择随提交保存在现有 Session/Run 的 `media_options.skillStyleId` JSONB 中，未发送的选择仍是本地草稿；不增加第二份配置表或数据库字段，因此无需结构迁移。图片资源、规则和清单均参与技能 revision，修改后重建并重启服务，对新任务生效。

接受任务时，Go 验证技能版本、所选图片模型参考容量与资源归属，将两张核心参考幂等导入当前用户的素材，和任务/队列写入共用事务；冻结规则和素材 ID 写入既有加密 execution snapshot。导入失败或模型容量不足时返回错误，不能降级成仅文字风格。登录后的预览 GET 只读取精确修订、白名单图片，不创建素材或生成任务。

生成时服务端强制合并两张风格参考，即使模型传入空参考列表也不会漏掉它们；用户输入在前、风格参考在后，去重后按实际次序附加参考职责和设计规则。独立会话使用 InputAssetIDs；画布通过原有待批准批次创建或复用参考节点和连线，保存回执确认后才能提交生成。模型重试和修改沿用原任务冻结风格；明确的重新创作可重新选包。模型最大参考数、画布引用限制和真实供应商输入校验继续有效，不静默截断。

六个风格为自然植物护肤、日式茶感极简、东方纸感工艺、黑金电影质感、高彩复古印刷、冷静现代品牌。每组固定两张执行参考，其余为按需读取的补充资料。技能要求保留用户正式 Logo、产品结构和准确文案，先产出样张再按授权扩展。验收记录及运行命令见 `docs/verification/brand-style-packs.md`。

### 品牌包装分类与内部参考（2026-11-13，后续调整）

新增 `packaging` /「品牌包装」分类，包含完整品牌识别系统构建器、品牌视觉系统设计、品牌 IP 资产包设计；品牌视频和动效仍保留原分类。前台筛选、管理员配置、OpenAPI 与服务端合法值同步。Goose `00066_brand_packaging_category.sql` 扩展数据库约束，并将这三项已有电商分类覆盖迁为品牌包装、递增版本；其他管理员配置保持不变。保存仍走原版本检查及管理员鉴权。

技能选项内打开风格与参考图库，点击风格查看包内全部图，再使用技能确认选择；输入框不再常驻独立风格按钮。任务接受后清空技能标签，历史会话中的技能和风格不自动回填下一条输入。失败或接受状态未知时保留待提交内容。

覆盖上一节的画布参考展示方式：两张内置参考继续冻结、导入、参与实际图片生成，但不再自动创建画布节点或连线。生成目标节点和用户主动选择的参考保持原保存规则。Agent 服务从冻结快照提取内部素材，通过 Go 专用参数传给生成模块；公开请求 JSON 不能设置该参数。画布输入仍逐项匹配已保存节点、租约和 revision，只有经 Agent 验证的内部参考可以附加；全部素材继续接受归属、模型容量与计费幂等检查。历史已经创建的节点不会自动删除。
