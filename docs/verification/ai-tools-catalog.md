# AI 工具目录与创作入口验收

2026 年 12 月 24 日，OpenGenCanvas 本地生产构建，独立 PostgreSQL、River 和测试账号。

打开工作台左侧的「AI 工具」，路径为 `/ai-tools`。六个分类页签可以用方向键、Home 和 End 切换。分类和入口写入地址栏，弹窗按 Escape 关闭，焦点回到入口。全部视图共 46 个独立入口，其中 34 个对应[即梦公开工具页](https://jimeng.jianying.com/ai-tool/tools)的工具位置，另有视频裁剪、截帧、图片标注、产品精修等 12 项原有工具。动作捕捉暂未开放，旧链接返回工具目录。独立的多片段视频剪辑器仍在「画布 → 添加节点 → 视频剪辑器」。

## 入口和依赖

| 工具 | 路由 | 操作和限制 |
| --- | --- | --- |
| 带货短剧 | `/marketing-studio?preset=commerce-drama` | 输入商品图、角色图与卖点，选剧情风格、开场和时长。时长取已发布视频模型的范围。 |
| 商品摄影 | `/marketing-studio?preset=product-photography` | 商品图、场景图和布光进入图片任务。 |
| 商品广告 | `/marketing-studio?preset=product-ad` | 按展示方式组织商品、场景与参考视频，使用现有视频生成参数。 |
| 广告海报复刻 | `/tools/hot-seller-replicate?preset=poster-remake` | 商品图和参考海报分别输入，可选平台、语言及新文案。 |
| 商品替换 | `/tools/hot-seller-replicate?preset=product-swap` | 商品图在前，原场景图在末，按融合要求生成，默认不加文字。位置通过文字描述控制，没有逐像素蒙版。 |
| 视频翻译 | `/ai-tools?utility=video-translate` | 个人空间内选择视频、目标语言和可选字幕，创建画布并预填多语配音技能草稿。先核对模型与预算再发送。 |
| 3D 导演台 | `/ai-tools?utility=director` | 新建有导演台节点的画布，直接进入场景。已有工程从原画布继续。 |
| 3D 渲染插件 | `/ai-tools?utility=render` | 下载 [Blender 或 Maya 脚本](../../apps/web/public/render-plugins/README.md)，在本机导出单帧 PNG 后手动导入图片编辑。 |
| 插件与 CLI | `/ai-tools?utility=connect` | 从已登录的连接服务读取 MCP 地址。支持命令行、ChatGPT、Claude、WorkBuddy 与通用 MCP 配置。授权和撤销沿用连接管理。 |

海报复刻和商品替换沿用[电商配置](../ecommerce-tools.md)的「爆款复刻」绑定，需要后台启用支持至少两张输入图的图片模型。未配置、停用或无权使用时保留原有权限与报价校验。真实模型、参数、价格和可用性以目标环境的服务端目录为准。本次没有修改目标环境的数据库或供应商配置。

视频翻译支持 15 种目标语言，可附带 12 KB 以内的 UTF-8 SRT 或 VTT。视频保存在个人画布，未发送的翻译草稿保存在当前标签页的会话存储。助手使用现有技能 `mm-short-drama-multilingual-dubbing`。无原字幕时依赖服务端技能运行环境和离线语音转写。配音还依赖可用音色及语音模型，需另行确认。打开工具与创建草稿均不会自动推理。

图片多尺寸同时支持固定像素 size 和比例 ratio 模型。先匹配原尺寸，否则匹配最接近的宽高比及像素量，再按目标尺寸裁切缩放。切换模型清理旧参数，服务端拒绝同时携带 size 与 ratio 的冲突目标。报价、提交和归档复用同一目标次序。

## 验收结果

- 前端全量 203 个文件、1,052 个测试通过。Web 类型检查、生产构建、变更文件格式检查与 lint、仓库策略、Git 空白检查均通过。
- Go generation 包通过。隔离 PostgreSQL 逐库运行 TestCanvasCollaborationIntegration、TestImageResizeIntegration、TestImageToolIntegration、TestImageReferencePricingIntegration 均通过。覆盖协作代次、权限变更、冲突回滚、同请求重放、多图计价、作品归档和图片队列。生成类集成测试使用真实 River 队列和模拟上游。
- 1440 × 960 及 390 × 844 浏览器验证目录、分类、焦点、弹窗、下载与手动导入。五个营销入口用隔离库中的测试模型目录经正式报价接口返回费用。测试费率只用于验证数据流，不能据此推算正式积分或供应商账单。
- 3D 导演台进入编辑器并显示已保存。视频翻译上传 MP4、SRT，选英文和日语，检查原视频入库、技能、字幕时间和语言出现在未发送草稿。未验证付费翻译、转写、配音或成片。
- Blender 5.2.2 出厂场景实际导出 128 × 96 RGB 与透明 PNG。Maya 只验证了模拟命令和文件行为，实际使用 Playblast 视口导出，未做 Maya 宿主实测。外部客户端只验证配置生成，没有发起 OAuth 或真实助手任务。
- 本轮外部工具联调未新增付费请求。没有发布、推送或更改正式服务启用状态。

## REA 观察依据

只观察公开界面，独立实现交互。未访问登录后的生成结果、内部计价或模型逻辑。以下为本次浏览器场景取证标识。

| 观察范围 | 场景标识 |
| --- | --- |
| 首屏分类、工具图卡 | `ev_ef770fb484cff505210348c7cd921fa652a5018c018869f39e1b34d726484c99` |
| 分类切换、视频翻译多选与素材来源 | `ev_5ff875255837b4eef6cfa56682338633c6f66867f9f38288629dfea05d64f070` |
| 带货短剧的商品、人物与风格选择 | `ev_4f0872d76faf7df4278985e3422c79c7dc3e4ece673520e0da4c46ed8ab07c29` |
| 导演台入口触发登录 | `ev_02dba2c70a43940b855ea98f0dcd14cfcf49561f0cd7d2d7f207c60a0d30cf75` |

对公开入口和表单的观察可信度较高。商品替换额外场景仅有部分记录，双图角色依照现有电商接口验证。参考站登录后的算法、成片质量和价格均无法从公开界面确认。
