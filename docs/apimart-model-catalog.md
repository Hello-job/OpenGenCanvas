# APIMart 模型目录与执行状态

核对日期：2026-10-26。来源为 APIMart 官方 API 文档及公开市场目录；不是对账户 Key 权限或真实付费生成结果的保证。

画布图片工具通过 APIMart 接入。去背景、图层分离和图片多尺寸支持 Nano Banana 3 与 Seedream 5.0 Pro。扩图和图层重绘使用 Seedream 5.0 Pro。渠道添加后需启用模型、配置相应操作的积分规则并上架，前台才会显示可用选项。完整接口差异见 [tamen 接入核对](tamen-node-integration.md)。

## 当前精简目录

当前精选目录包含 **18 个图片、22 个视频、3 个音频模板**，另有 13 个对话参考 ID。图片和视频每个系列最多保留两个实际选项。内置 APIMart 插件自动读取全部精选媒体模板。对话使用插件独立维护的 14 个预设，保留已有的 3 个 GPT 选项，增加 11 个具有适配协议和令牌上限的选项。GPT-5.3-Codex 的 [Responses 接口](https://apimart.ai/zh/model/llm/gpt-5.3-codex)和缺少 APIMart 上限资料的 MiMo V2.5 Pro 未纳入自动配置。

权威选择表为 `internal/models/curated_catalog.json`，随程序发布，由管理员目录和一次性绑定归档共同消费。新增版本须人工核对官方目录后更新选择表及测试，不根据名称排序猜测版本。

多余的 APIMart 发布绑定通过 `published_models.archived_at` 归档并停用，配置版本加一；归档使用原有配置锁、版本检查和同一事务，冲突整体回滚。归档条目不再出现在管理、画布或 Agent 选择列表，也不能接受新任务。旧任务、运行、素材、加密执行快照和完整模板定义保留；不会迁移历史任务到新型号。连接、密钥及保留条目的设置不变。历史引用、权限、版本冲突、重新添加与事务回滚均有真实 PostgreSQL 集成验证。

下方完整表用于说明已实现的协议与历史模板，不表示这些型号全部出现在当前默认列表。

## 管理与启用

- 打开 `/admin/providers` 的[中转站插件](../relay-plugins/README.md)，核对 APIMart 域名并填写密钥。媒体和对话模型共用同一条渠道。保存连接、启用模型、读取目录均不会触发生成。
- 有同名或同地址渠道时，打开已有渠道管理模型。插件不会覆盖原有绑定和定价。
- 公开列表只返回管理员已发布、连接已启用的模型和公开参数，不返回密钥、请求头或执行协议。
- 文本预设只在官方公开目录有输入/输出上限时提供这些值；缺失上限的模型可保存草稿，需管理员按供应商确认值补齐后启用。预设不猜测工具调用、思考强度和上下文容量。
- 账户实际权限以官方 `GET /v1/models?expand=parameters` 和真实请求为准；未验证或未知的模型不能仅凭名称自动开放媒体生成。

## 权威数据与生效方式

| 配置 | 权威来源与存储 | 默认/范围 | 保存及生效 | 消费与验证 |
| --- | --- | --- | --- | --- |
| 媒体模板 | 官方逐模型文档；`internal/models/apimart_catalog.json` | 表内枚举、范围、默认值及参考图数量；每次一个生成请求 | 随程序发布；参数修订改变后旧节点保留输入并报告冲突 | Go 参数校验、APIMart 请求映射；模型契约单测、真实 PostgreSQL 集成 |
| 文本预设 | 官方模型家族页面；`internal/models/chat_presets.json` | 官方已公开上限；未公开的保持空值 | 选择后复制为草稿；管理员保存到 `published_models.chat_config` | 服务端验证、Pi 运行时；现有管理员权限/版本/持久化集成测试 |
| 模型发布 | `published_models` | 一个模板/接入与连接绑定；管理员可缩小参数范围 | 版本检查、事务保存，仅影响新任务 | 画布和 Agent 公开目录 |
| 执行协议快照 | 接受事务内复制当前模板的字段映射、端点及素材规则，使用既有 AEAD 加密 | 只允许内置图片、视频及 Midjourney 端点 | 与任务和 River 同事务提交；不受后续模板或连接编辑影响 | Worker 提交、轮询、归档；模拟上游 + 数据库/队列验证 |
| 画布视频 | `canvas_nodes.data.assetId`、`last_task_id`；`canvas_node_video_assets` 引用索引 | 仅所属账户的 `video_assets`；沿用画布 lease/revision | 批量保存同事务；Worker 不改节点 JSON | 视频节点播放、刷新恢复；真实 PostgreSQL 及浏览器验证 |

参考图按照模型规则保留顺序。只接受公网 URL 的模型通过 APIMart 图片上传接口暂存素材；已有 Seedream 4.5/Nano Banana Pro 链路保留 Base64 行为。不会把供应商认证或自定义头发送给输出 CDN。请求结果未知时沿用原来的 uncertain 语义，不自动重发计费 POST。

已开放基本文生媒体、参考图生成、Wan 2.7 源视频编辑与 Kling 2.6/3.0 动作控制。源视频输入必须是同账户素材，画布连线按顺序解析；接受事务冻结素材 ID 与公网服务地址。Worker 生成只绑定当前任务及该视频素材的 AEAD 访问令牌，有效期 24 小时，不向浏览器或任务响应返回链接。服务端按任务输入和素材归属重新授权，普通用户不能凭素材 ID 读取其他账户视频。部署须配置公网可访问的 HTTPS `PUBLIC_URL`；本机 HTTP 地址提交参考视频任务时返回 `video_input_delivery_unavailable`，不会入队或发起计费请求。

未开放的高级模式包括参考音频、多镜头结构化输入和 Midjourney 后续操作；这些不通过任意 JSON 透传绕过参数或素材权限检查。部分格式/实际视频时长限制仍由上游检查，失败向上传递，不改写输入。

历史完整定义包含 177 个文本选项（61 个有公开输入/输出上限）、46 个图片模板、52 个可执行视频模板，另有 Kling 4.0 Flash 一项待适配；当前默认列表以上方精简目录为准。

## 图片模板

[Nano Banana 3](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-3/generation#decompose-an-image-into-layers) 使用 `gemini-nano-banana-3`。抠图和分层传一张参考图、提示词、`layer_decomposition: true`、`n: 1` 和 PNG 输出格式，省略 `size` 和 `background`。模板提供 1K、2K 两档。按返回顺序将第一张 PNG 作为不透明背景，其余作为同尺寸的透明前景。普通图片生成保留单图处理。

图片多尺寸按每个目标匹配模型支持的比例，分别计价、提交并归档到目标像素尺寸，单批最多八个尺寸。

2026-10-30 第三批：Seedream Pro 模板修订为 `apimart-2026-10-30-v5`，公开 `imageOperations: [expand, cutout, layers, layer-redraw]`，权威协议为 [Seedream 5 Pro](https://docs.apimart.ai/en/api-reference/images/seedream-5-0-pro/generation)。能力存于内置目录及执行协议快照，非管理员任意参数；保存或启用不触发请求，新的操作只在用户点击生成后消费。旧任务沿用冻结快照，旧节点保留输入并按既有修订冲突处理。

扩图通过单张带透明留白的 PNG 参考图执行，显式 frame 取代普通 ratio；框内原图完整保留，输出恢复目标像素和原图像素。选区宽高 32..4096、面积不超过 4,194,304、宽高比不超过 16；不足上游最低面积时等比放大请求，归档恢复选区尺寸。抠图来源面积 262,144..36,000,000，准备为单 PNG，使用 layer_decomposition/size=auto/output_format=png，最多 17 张输出；前景必须具有透明像素和可见内容。普通生成不增加数量控件。

上述限制由 Go 在接受前校验、Worker 在参考图/输出归档时消费；无新后台可编辑开关，原有单图大小、账户存储与素材数限制继续生效，多结果预留按输出数量核算。默认选中第一个前景，选择其他结果使用正式画布保存。实现、错误及真实数据库/模拟供应商/浏览器验证见 [第二批验收](verification/canvas-image-operations.md)，尚未进行真实付费供应商验证。分层和透明重绘使用相同已审核连接。`layers` 的最多 16 个归一化框选由服务端拼入分解提示词，结果默认底图并保留全部前景；`layer-redraw` 要求一个实际含透明与可见像素的 PNG 参考图，发送 background=transparent、output_format=png、size=2K，输出同样校验透明 PNG。两项均由用户显式生成，重绘完成后显式应用；合成是浏览器本地处理与正式素材上传，不发起计费生成。新能力验证见 [第三批验收](verification/canvas-image-layers.md)。

| 模型 ID | 状态 | 权威来源 |
| --- | --- | --- |
| `flux-2-flex` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-2/generation) |
| `flux-2-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-2/generation) |
| `flux-2-max` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-2/generation) |
| `flux-kontext-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-kontext/generation) |
| `flux-kontext-max` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-kontext/generation) |
| `flux-3-image` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-3-image/generation) |
| `flux-3-image-klein` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/flux-3-image-klein/generation) |
| `gemini-2.5-flash-image-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-2.5-flash/generation) |
| `gemini-2.5-flash-image-preview-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-2.5-flash/generation) |
| `gemini-3-pro-image-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3-pro/generation) |
| `gemini-3-pro-image-preview-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3-pro/generation) |
| `gemini-3.1-flash-image-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3.1-flash/generation) |
| `gemini-3.1-flash-image-preview-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3.1-flash/generation) |
| `gemini-3.1-flash-lite-image` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3.1-flash/generation-lite) |
| `gemini-3.1-flash-lite-image-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-3.1-flash/generation-lite) |
| `gemini-nano-banana-2.1` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-2.1/generation) |
| `gemini-nano-banana-3` | 基础生成、图片多尺寸、抠图、分层 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-3/generation) |
| `gemini-nano-banana-2.1-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gemini-nano-banana-2.1/generation) |
| `gpt-image-1-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-1/generation) |
| `gpt-image-1.5-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-1/generation) |
| `gpt-image-2` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-2/generation) |
| `gpt-image-2-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-2/official) |
| `gpt-image-2.5-flare` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-2.5/generation) |
| `gpt-image-2.5-sunburst` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-2.5/generation) |
| `gpt-image-2.5-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/gpt-image-2.5-ext/generation) |
| `grok-imagine-1.5-apimart` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/grok-imagine/generation) |
| `grok-imagine-image` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/grok-imagine/generation) |
| `grok-imagine-image-quality` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/grok-imagine/generation) |
| `grok-imagine-2.0-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/grok-imagine-2.0-ext/generation) |
| `grok-imagine-image-2.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/grok-imagine-2.0-ext/official) |
| `hy-image-v3.5-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/hy-image-v3.5-preview/generation) |
| `imagen-4.0-apimart` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/imagen-4.0-apimart/generation) |
| `mai-image-2.6` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/mai-image-2.6/generation) |
| `mai-image-2.6-flash` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/mai-image-2.6/generation) |
| `qwen-image-2.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/qwen-image/generation) |
| `qwen-image-2.0-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/qwen-image/generation) |
| `qwen-image-3.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/qwen-image-3.0/generation) |
| `qwen-image-3.0-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/qwen-image-3.0/generation) |
| `seedream-4.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/seedream-4/generation) |
| `seedream-4.5` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/seedream-4.5/generation) |
| `seedream-5-0-lite` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/seedream-5-lite/generation) |
| `seedream-5-0-pro` | 基础生成、图片多尺寸、抠图、分层、扩图、图层重绘 | [文档](https://docs.apimart.ai/en/api-reference/images/seedream-5-0-pro/generation) |
| `seedream-5-0-flash` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/seedream-5-0-flash/generation) |
| `wan2.7-image` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/wan2.7-image/generation) |
| `wan2.7-image-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/wan2.7-image/generation) |
| `z-image-turbo` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/z-image-turbo/generation) |
| `midjourney` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/images/midjourney/imagine) |

## 视频模板

| 模型 ID | 状态 | 权威来源 |
| --- | --- | --- |
| `seedance-1-0-pro-fast` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/doubao/generation) |
| `seedance-1-0-pro-quality` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/doubao/generation) |
| `seedance-1-5-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-1-5-pro/generation) |
| `seedance-2.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-2-0/generation) |
| `seedance-2.0-fast` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-2-0/generation) |
| `seedance-2.0-mini` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-2-0/generation) |
| `seedance-2-5-flash` | 480p / 720p，4–30 秒；支持单张参考图、单段参考视频。按秒预估，按回执计费 Token 结算 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-2-5-flash/generation) |
| `seedance-2.5` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/seedance-2-5/generation) |
| `flux-3-video` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/flux-3-video/generation) |
| `gemini-omni-flash-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/gemini-omni-flash-preview/generation) |
| `gemini-omni-1.1-flash` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/gemini-omni-1.1-flash/generation) |
| `gemini-omni-1.1-flash-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/omni-flash-ext/generation) |
| `grok-imagine-1.5-video-ext` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/grok-imagine/generation) |
| `grok-imagine-video` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/grok-imagine/official) |
| `grok-imagine-video-1.5` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/grok-imagine/official) |
| `happyhorse-1.0` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/happyhorse-1.0/generation) |
| `happyhorse-1.1` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/happyhorse-1.1/generation) |
| `kling-v2-6` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v2-6/generation) |
| `kling-v3` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v3/generation) |
| `kling-v3-omni` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v3-omni/generation) |
| `kling-video-o1` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-video-o1/generation) |
| `kling-3.0-turbo` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-3.0-turbo/generation) |
| `kling-v4` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v4/generation) |
| `MiniMax-Hailuo-02` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/minimax-hailuo/generation) |
| `MiniMax-Hailuo-2.3` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/minimax-hailuo-2.3/generation) |
| `MiniMax-Hailuo-2.3-Fast` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/minimax-hailuo-2.3/generation) |
| `MiniMax-H3` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/minimax-h3/generation) |
| `MiniMax-H3-Max` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/minimax-h3/max) |
| `pixverse-v6` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/pixverse-v6/generation) |
| `pixverse-v6-max` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/pixverse-v6-max/generation) |
| `skyreels-v4-fast` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/skyreels-v4/generation) |
| `skyreels-v4-std` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/skyreels-v4/generation) |
| `veo3.1-fast` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/veo3/generation) |
| `veo3.1-quality` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/veo3/generation) |
| `veo3.1-lite` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/veo3/generation) |
| `veo3.1-fast-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/veo3/generation-official) |
| `veo3.1-quality-official` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/veo3/generation-official) |
| `viduq3-pro` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/vidu-q3-pro/generation) |
| `viduq3-turbo` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/vidu-q3-pro/generation) |
| `viduq3` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/vidu-q3/generation) |
| `viduq3-mix` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/vidu-q3/generation) |
| `viduq4-preview` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/vidu-q4-preview/generation) |
| `wan2.5-preview` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.5/generation) |
| `wan2.6` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.6/generation) |
| `wan2.7` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.7/generation) |
| `wan2.7-r2v` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.7-r2v/generation) |
| `wan2.7-videoedit` | 需要源视频 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.7-videoedit/generation) |
| `wan3.0-video` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan3.0-video/generation) |
| `wan3.0-video-prime` | 基础生成已接入 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan3.0-video/generation) |
| `wan2.6-i2v-flash` | 需要参考图 | [文档](https://docs.apimart.ai/en/api-reference/videos/wan2.6/i2v-flash-generation) |
| `kling-v2-6-motion-control` | 需要参考图和源视频 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v2-6/kling-v2-6-motion-control-generation) |
| `kling-v3-motion-control` | 需要参考图和源视频 | [文档](https://docs.apimart.ai/en/api-reference/videos/kling-v2-6/kling-v2-6-motion-control-generation) |
| `wan2.6-i2v` | 需要参考图 | [文档](https://apimart.ai/model/wan-2-6-i2v) |

## 文本目录来源

[gpt](https://apimart.ai/model/llm/gpt), [claude](https://apimart.ai/model/llm/claude), [gemini](https://apimart.ai/model/llm/gemini), [deepseek](https://apimart.ai/model/llm/deepseek), [qwen](https://apimart.ai/model/llm/qwen), [grok](https://apimart.ai/model/llm/grok), [glm](https://apimart.ai/model/llm/glm), [kimi](https://apimart.ai/model/llm/kimi), [minimax](https://apimart.ai/model/llm/minimax), [codex](https://apimart.ai/model/llm/codex), [last](https://apimart.ai/model/llm/last)。嵌入、语音转写模型使用其他端点，已从文本对话选项排除。

## 验证记录

- PostgreSQL、River、鉴权 HTTP 与本地素材：管理员版本/权限、任务幂等、入队回滚、历史连接快照、未知 POST 不重发、视频任务提交、画布版本/接管保护、视频结果保存恢复、源视频有时限令牌和跨素材拒绝；上游由测试 Transport 模拟。
- 前端：名称/ID 搜索、文本预设、共享媒体任务状态、视频输入数量、跨类型任务结果隔离和自动比例尺寸；使用正式路由另做浏览器验收。
- 已使用现有 APIMart 连接只读核对 320 条账户模型元数据，未进行真实付费图片、视频或文本调用；模板上线不等于付费验证通过。账户实际可用范围仍受 Key 分组/模型白名单影响。

## 完整定价目录对照

另核对了官网公开 [完整定价目录](https://apimart.ai/api/pricing/models/all)：190 个 llm 定价项、49 个 image 定价项、56 个 video 定价项。定价项不全是可独立选择的生成模型：包括同一模型的编辑计费项、别名、音频/嵌入/审核/实时接口，以及不在当前统一 Chat 协议的旧 Completions 型号。

- 将家族页面未列出的 33 个对话型号补充为文本预设；没有公开上限的继续要求管理员确认，不凭定价推断能力。
- `seedream-4-0`、`seedream-4-5` 已由对应点号规范 ID 覆盖；`Omni-Flash-Ext` 的公开 alias 为 `gemini-omni-1.1-flash-ext`，使用后者提交。Grok 1.5 edit 是已有参考图生成的计费项。
- `MiniMax-H3-Context-IR` 是提示词增强文本操作，`MiniMax-H3-Regeneration` 是已有 H3 任务的二阶段再生成；人像版 `seedance-2.0-face`/`seedance-2.0-fast-face` 尚未取得足够明确的专用参数与资源合同，未作为普通文生视频模板开放。
- `dall-e-3` 和定价 ID `gpt-image-1` 尚无本次取得的 APIMart 异步生成合同；当前 GPT Image 1 使用官方文档明确支持的 `gpt-image-1-official`。DALL-E 3、旧 Completions 型号及专用操作不能只依据价格记录伪装为已适配。账户元数据只给出了通用基础 Schema，仍需明确专用合同后才能开放。

## 后续中转站与供应商

连接名称与协议选择分开：`APIMart 兼容` 表示当前异步媒体协议，不限制运营商名称。管理员可配置其他公开 HTTPS Base URL、加密请求头、加密 Key、超时与并发限制；兼容协议不需要修改画布或任务合同。文本采用通用 OpenAI Chat Completions 连接，自定义地址可以主动选择 APIMart 目录预设，再核对上游 ID 与限制，也可使用自定义型号。已有连接和发布模型不会被批量导入覆盖。

新增不同协议应实现对应受审适配器和模型模板，不允许把上游返回的任意 endpoint 或 JSON Schema 直接变成可执行配置。参数映射、默认值和素材要求保存在内置声明式模板，接受时冻结；用户请求只能携带已校验的公开参数和素材 ID。

本次已将匹配现有连接的 98 个可执行媒体模型加入后台，并创建对应文本预设；61 个文本模型有公开能力上限，可启用，116 个保持草稿。原有模型的版本、参数覆盖与启停状态保留。Kling 4.0 Flash 在市场页面出现，但目前没有取得其独立模型 ID 与参数合同，目录明确标记待适配且服务端拒绝启用。

最终运行核对：本地 Go 服务已重新加载目录，公开可执行媒体为 46 个图片和 52 个视频；文本公开列表另保留原有用户模型。本次导入重复执行没有新增或覆盖记录。真实 PostgreSQL/队列集成测试、前端检查及浏览器视频保存恢复通过；未执行真实供应商计费生成。
