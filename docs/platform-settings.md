# 平台设置

平台管理提供顶部公告（`/admin/settings/announcement`）、资源与运行策略（`/admin/settings/runtime-policy`）和存储服务（`/admin/settings/storage`）。配置由 Go 校验并通过 GORM 保存到 PostgreSQL，数据库结构与初始数据由 Goose 管理。

## 配置保存合同

- `platform_settings` 保存 `runtime_policy`、`storage` 和 `announcement`，初始版本为 1。管理员通过 GET 读取，通过 PUT 提交完整草稿和读取时的版本。Go 锁定设置行并比较版本。写入成功后版本加一，冲突返回 409。
- Start 校验进入后台的权限，Go 核对管理 API 调用者是启用的管理员。管理接口禁止缓存，写入要求同源、JSON 与 `X-OpenGenCanvas-Request`。
- 配置和 `platform_setting_audits` 在同一事务提交。审计保存配置的可审计字段、版本与操作者。任一步骤失败时整体回滚。
- 页面区分读取、草稿、保存与连接测试状态。读取失败不开放编辑；抽屉提供取消和离开保护，提交期间禁止重复操作与关闭。409 或未知保存结果保留草稿并停止再次提交，关闭后重新载入核对。
- 所有可编辑业务策略由管理员维护，代码中的 `platform.Defaults` 与 `platform.Validate` 定义默认值、合法范围与硬上限；存储在 `platform_settings.value`。硬解码/内存边界不会因后台提高配额而放宽。

## 官网顶部公告

在「平台管理 → 顶部公告」点击「编辑」，填写文案和可选的按钮文字、跳转链接。点击「预览」查看当前草稿，打开「启用」并保存。已保存的配置决定官网首页唯一的公告，后台重新读取时按服务端时间更新排期状态。

| 字段 | 默认值与合法范围 |
| --- | --- |
| 启用 | 默认关闭。打开后按排期展示 |
| 公告文案 | 启用时必填，最多 80 个字符的纯文本 |
| 按钮文字与链接 | 成对填写，默认空。文字最多 20 个字符，链接最多 2048 字节，支持站内绝对路径（如 `/#pricing`）或 HTTPS 地址 |
| 开始与结束时间 | 表单使用北京时间（UTC+8），Go 保存 UTC 时间。开始留空立即生效，结束留空持续展示。同时设置时，结束时间须晚于开始时间 |
| 允许关闭 | 默认开启。浏览器以 Cookie 记录关闭的发布版本，每次成功保存生成新版本 |
| 样式 | 默认中性，可选择渐变 |

Go 按当前 UTC 时间判定公告是否处于生效区间，起点包含，终点排除。官网通过 Start 首屏读取 `GET /api/v1/announcements/active`。公开响应仅包含当前有效公告及刷新间隔。已打开的首页会在排期边界附近重新读取，到期自动收起。窗口恢复焦点时重新读取，常规刷新间隔为 60 秒。

部署时应用 Goose `00072_home_announcement.sql`，再更新 Go、官网及管理后台。迁移创建默认停用的公告设置。

本地隔离验收覆盖真实 PostgreSQL 上的权限、请求校验、409 和审计失败回滚。真实浏览器路由覆盖编辑、预览、保存、360px 窄屏、关闭后刷新、新版本重新展示，以及已打开首页的定时上下线。

## 资源与运行策略

下表字段以 `Policy` 为根。所有字段按整份 policy 保存。资源/频控用于下一次新写入；已接受任务的预算进入加密执行快照，修改配置不会重写旧任务。

| 字段 | 默认 | 合法范围 | 消费位置与生效范围 |
| --- | --- | --- | --- |
| resource.agentImages | 8 张 | 1–32 | 对话模型开启图片理解后，未单独设置时使用的图片数量 |
| resource.agentDocuments | 10 个 | 1–32 | 每条消息按文档 ID 去重，适用于本地文件和飞书导入 |
| resource.agentDocumentMB | 20 MB | 1–20 | 上传和发送时均检查原文件大小，渠道可设置更小的限制 |
| resource.agentDocumentsMB | 50 MB | 单个文档上限至 640 | 每条消息的文档原文件合计，不含图片。渠道可覆盖 |
| resource.uploadImageMB | 30 MB | 1–30 | 图片导入、裁剪、标注、重绘上传；新上传按实际文件字节校验 |
| resource.generatedImageMB | 30 MB | 1–30 | 图片任务接受时冻结并预留容量；Worker 下载/合成后、归档前检查 |
| resource.generatedVideoMB | 256 MB | 1–256 | 视频任务接受时冻结并预留容量；Worker 归档前检查 |
| resource.dailyUploadMB | 0 | 0–1,000,000,000 MB | `resource_upload_usage` 按账户、UTC 自然日累计已提交的图片上传；0 不限制 |
| resource.storedFileMB | 0 | 0–1,000,000,000 MB | 图片/视频素材记录字节数与待归档任务的预留字节合计；0 不限制 |
| resource.assetCount | 0 | 0–1,000,000,000 | 账户图片/视频素材与任务预留名额合计；0 不限制 |
| resource.canvasCount | 0 | 0–1,000,000,000 | `canvas.Service.Create` 限制账户画布数量；0 不限制 |
| task.imageWorkers | 4 | 1–32 | 媒体 River 队列每进程 MaxWorkers；保存后重启 Go 服务生效 |
| task.agentWorkers | 4 | 1–32 | Agent River 队列每进程 MaxWorkers；保存后重启 Go 服务生效 |
| task.activeMedia | 20 | 1–1000 | 媒体任务接受事务限制账户排队、提交、处理和归档中的任务数 |
| task.activeAgent | 20 | 1–1000 | Agent 接受事务限制账户 queued/running/waiting_* 运行数 |
| task.queueTimeoutMinutes | 60 分钟 | 1–1440 | 媒体/Agent 接受时冻结；Worker 开始执行时拒绝超过等待预算的任务 |
| task.imageTimeoutMinutes | 30 分钟 | 1–1440 | 图片任务从 started_at 起的业务预算；未知提交结果保留 uncertain，不自动重发 |
| task.videoTimeoutMinutes | 30 分钟 | 1–1440 | 视频任务从 started_at 起的业务预算；不自动重新生成 |
| task.agentRunTimeoutSeconds | 180 秒 | 10–3600 | Agent 累计活跃执行预算，等待回答、批准、生成和画布保存期间暂停计时；接受时冻结 |
| task.agentStepTimeoutSeconds | 180 秒 | 10–600，且不超过单轮预算 | 单步模型请求取此值与连接超时较小值，接受时冻结 |
| task.agentOutputTokens | 4096 | 256–131072 | 普通 Agent 单步输出取此值、型号输出上限、上下文窗口四分之一的最小值 |
| task.studioOutputTokens | 32768 | 256–131072 | 3D-BOX 单步输出专用预算；与模型输出及上下文四分之一取最小值；新任务接受时冻结 |
| task.agentModelCalls | 16 | 1–64 | 按该运行已持久化的 model steps 限制模型调用次数 |
| task.agentToolCalls | 32 | 1–128 | 按该运行已持久化的 tool steps 限制工具调用次数；单次响应仍受原有结构硬上限限制 |
| task.agentMediaRequests | 4 | 1–32 | 限制单轮创建的图片/视频提案数；不扩大用户的手动/自动审批权限 |
| request.taskCreatePerMinute | 60 | 1–100000 | 账户接受的媒体任务和 Agent 运行共用一分钟窗口；不计轮询、保存、测试 |
| request.uploadPerMinute | 60 | 1–100000 | 账户接受的图片上传；重试已提交回执不重复计数 |
| request.canvasCreatePerMinute | 30 | 1–100000 | 账户新建画布；同 ID 的幂等读取不重复计数 |
| request.canvasSavePerMinute | 600 | 1–100000 | 账户保存的新增量批次；同 requestId 与请求体读取回执不重复计数 |
| request.circuitFailures | 5 | 0–100 | 一分钟内连接实际创建请求的失败阈值；0 关闭熔断。Agent 计传输失败、401/403、429 和 5xx；媒体计 Submit 返回的失败 |
| request.circuitOpenSeconds | 60 秒 | 1–3600 | `provider_circuits` 持久化共享熔断到期时间；预算随任务冻结，状态跨进程共享 |

频控窗口从首次接受操作起算一分钟，权威时间由 Go UTC 时钟产生，状态保存在 PostgreSQL；拒绝的业务事务不累计成功写入额度。登录/密码恢复继续沿用账户模块独立的防护规则。

### 对话附件

在「资源与运行策略 → 对话附件」中编辑平台默认值。在「渠道与模型 → 模型与协议 → 对话附件」中可只改某一项，清空即恢复继承。平台调整无需重新上架模型。用户端刷新模型目录即可查看新值。服务端在受理新消息时读取策略，已受理任务继续使用原快照。

文档大小按 1 MB = 1,048,576 字节计算。单个文档不得超过平台上传上限、渠道单文件上限和本条消息总上限中的最小值。图片上传大小继续由资源配额控制。文档提取和模型上下文还有独立约束，见[对话附件](channel-offers.md#对话附件)。

### 配额与生成事务

账户资源创建使用同一个 PostgreSQL advisory transaction lock，再核对已有资源与预留量。上传配额、日用量、素材记录和上传回执同事务提交。画布数量检查与创建同事务提交；保存仍锁定原画布行并保持既有租约、revision 与回执语义。

生成接受时按该任务单文件上限预留容量和一个素材名额，`resource_reservations` 与业务任务、节点 last_task_id、River 作业同事务提交。空间不足在付费调用前拒绝。归档成功时，在同一事务把预留替换为真实素材并标记成功；终态失败/未知结果释放预留。历史已接受任务按原预算完成归档，降低配额不删除旧素材。容量是平台已登记素材与预留量，不是对整个磁盘或 Bucket 的扫描结果。

降低 Worker 数不即时中断任务，需重启服务。连接并发、模型能力与既有后台连接配置继续独立。熔断只阻止后续创建调用：媒体任务保持排队至到期/恢复，Agent 尚未发出的模型步骤返回明确错误；轮询和归档继续，不切换供应商、不自动重发计费 POST。

## 存储服务

| 字段 | 权威来源 / 默认 / 范围 | 保存、生效与消费者 |
| --- | --- | --- |
| provider | 管理员；默认 local；仅 local / oss / cos | 保存选择后用于新上传与新接受任务；本轮不接入 S3、CDN 或个人配置 |
| localPath | 部署者 `LOCAL_STORAGE_PATH`；默认 `data/media`，展示绝对路径 | 只读，不能从浏览器输入任意服务器目录；挂载调整需由部署者完成并重启 |
| region | 云厂商 Bucket 所属地域；OSS 表单初始 cn-hangzhou、COS ap-guangzhou | 云存储必填；3–64 位小写字母/数字/连字符，不自动推断 Bucket 真实归属 |
| bucket | 管理员提供已有 Bucket；3–63 位小写字母/数字/连字符 | COS 需包含 `-APPID`；后端不创建 Bucket |
| pathPrefix | 管理员；默认 opengencanvas；1–128 位字母/数字、连字符、下划线或分层路径 | 禁止路径逃逸、空层与尾斜杠；对象 key 为前缀/素材 UUID |
| accessKeyId | OSS AccessKey ID / COS SecretId；无默认，最多 256 字符 | 加密保存；GET 只返回是否配置，同厂商编辑留空保留；切换厂商须重新填写 |
| accessKeySecret | OSS AccessKey Secret / COS SecretKey；无默认，最多 512 字符 | 同上；不回传明文，不放浏览器持久缓存、River Args、日志或 URL |
| transferTimeoutSeconds | 管理员；默认 120 秒；10–600 | 随存储修订冻结，用于云对象 Put/Get/Delete 与连接测试；测试清理额外最多 30 秒 |
| endpoint | 后端由 region/bucket 构造官方 HTTPS 域名 | 只读，不接受任意代理、HTTP、内网或自定义主机 |

OSS 使用 `github.com/aliyun/alibabacloud-oss-go-sdk-v2@v1.6.1`（Apache-2.0），COS 使用 `github.com/tencentyun/cos-go-sdk-v5@v0.7.76`（MIT）。使用显式后台凭据和官方原生签名，不从云主机/环境自动发现其他身份。二者复用已有出站网络校验：DNS 与实际连接 IP 检查、TLS 校验、无环境代理、不跟随重定向。SDK 的存储重试不触发生成。

官方接口依据：[OSS Go SDK V2](https://www.alibabacloud.com/help/en/oss/developer-reference/manual-for-go-sdk-v2/)、[COS Go SDK](https://github.com/tencentyun/cos-go-sdk-v5)。

### 存储修订与访问

云设置每次保存创建不可变的 `storage_profiles`，配置整体由现有 AES-GCM 主密钥加密，AAD 绑定 profile ID。当前选择写入 `platform_settings.storage`。新上传在事务内取得修订，新生成任务在接受事务绑定 `image_tasks.storage_profile_id`；完成时写入对应素材表。修改 Bucket、路径、凭据或存储方式不会改变已接受任务和历史素材的修订。旧凭据若在云端被撤销，依赖它的旧素材会读取失败；历史修订的凭据轮换/迁移是后续独立功能。

本地素材保持现有 UUID key、`os.OpenRoot` 目录约束及授权接口，旧记录的 profile ID 为 NULL。图片引用、重绘原图、生成归档、图片/视频预览和下载，以及任务授权的视频参考输入，均通过 `storage.Store` 消费。云素材经账户/任务输入授权后从同源接口代理返回，支持单范围读取；不把供应商认证、存储认证或任意上游响应头透传给浏览器。

### 连接测试

保存与启用不会发出任何云存储或模型请求。管理员显式点击连接测试时，按已保存的版本写入一个随机临时对象、读回核对内容、删除对象；失败也尝试有界清理。测试不创建业务素材、不生成图片、不改变默认存储。测试状态仅绑定当时的配置版本，期间配置变化则返回 409，不把旧测试结果标成新配置通过。测试通过不证明模型生成成功。

## 升级与验证

运行 `make migrate` 应用 Goose 00017，再重启 Go 服务。数据库、媒体目录和 `MODEL_ENCRYPTION_KEY` 应一起备份；不能只保存数据库。回退迁移遇到云素材、带云位置的任务或资源预留时主动拒绝，不丢弃引用。

验证范围与结果见 验收记录。`make test-auth` 使用独立 PostgreSQL 库验证权限、回滚、配额、任务快照与 River；云存储测试使用官方 SDK 加模拟对象服务，没有真实云账号凭据时不能把它称为 OSS/COS 实机验收。


### 3D-BOX 输出预算升级（00040）

Goose `00040_studio_output_budget.sql` 为尚未设置的 `runtime_policy.task.studioOutputTokens` 回填32768并递增版本；不改变普通 Agent 的 `agentOutputTokens` 或已有显式场景值。后台 Agent 执行区读写该字段，沿用管理员权限、整份草稿保存与版本冲突合同；保存配置不调用供应商，下一次新场景请求生效。历史加密快照缺少该字段时继续使用原 `agentOutputTokens`，不把旧请求自动恢复成新预算。

新3D场景协议对 DeepSeek V4 默认思考配置使用直接代码输出（`thinking.type=disabled`），避免思考与完整代码争用输出额度；管理员显式设置的思考强度仍保留，普通Agent和旧场景协议不受该覆盖影响。依据 [DeepSeek 官方思考模式文档](https://api-docs.deepseek.com/guides/thinking_mode/)。源码建议使用函数与循环生成重复构件；较高输出上限不代表每次都需要完整用尽。

验证包括配置合法范围/权限/版本、冻结预算及模型/上下文上限、真实Node请求参数、截断代码不执行、不自动重发模型POST，以及页面错误翻译和“重新编辑”仅恢复草稿。
