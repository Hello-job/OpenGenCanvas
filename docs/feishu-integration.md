# 飞书连接与官方授权

Agent 工具现已纳入[统一插件管理](agent-plugins.md)：已有连接兼容迁入；新连接需通过插件 API 安装并启用。OAuth、能力偏好与凭据存储继续由本模块负责。

用户从 Agent 输入框「＋ → 全部应用 → 飞书」进入两步引导，无需手动填写 App ID、App Secret 或配置 OAuth 回调。管理入口为同一菜单中的「管理应用」和 `/integrations`。飞书是账号连接，现有技能入口保持独立。

## 用户流程

2026-11-09：普通连接流程只展示账号、状态、连接/补充授权、前往飞书配置及断开连接。用户无需先在 OpenGenCanvas 勾选权限；申请范围沿用服务端为已落地文档工具提供的默认值，已有连接继续保留已保存的选择和真实授权，不自动扩权。创建和用户授权仍在飞书官方页面完成，状态以服务端核验为准。

完整权限目录、搜索、用户/应用身份选择及复制配置收进默认关闭的「高级设置」，打开后才请求目录；目录读取失败不影响普通连接。高级设置只管理本地申请清单与调用限制，不代表飞书已开通或授权。未保存草稿阻止收起高级设置、断开连接、发起授权、导入和离开；可以保存或撤销。提交期间禁止关闭，保存失败保留草稿，409 不自动重试。无新增权限、存储结构、契约或飞书消息收发能力。

1. **创建飞书应用**。点击「连接飞书」，打开带有本次会话关联码的飞书官方 `/page/cli` 页面；用户在飞书创建或选择已有应用。OpenGenCanvas 服务端轮询接收应用凭据，并按当前 OpenGenCanvas 账号加密保存。
2. **授权飞书权限**。创建完成后准备用户授权步骤，原创建页保持打开；OpenGenCanvas 显示「第 2/2 步：授权飞书」，用户点击「打开授权窗口」后独立打开飞书页面。用户在飞书确认后，服务端取得用户令牌、核对身份与实际权限，验证成功后显示已连接。窗口被拦截、关闭或飞书隔离窗口时，再次点击恢复同一未过期步骤，不重新创建应用。

高级设置提供飞书官方完整权限目录，不再限于文档能力。2026-11-05 的目录快照包含 1,442 个 scope，覆盖消息、日历、通讯录、云文档、多维表格、会议、审批等业务；其中 696 项支持用户身份、1,339 项支持应用身份，部分权限同时支持两种身份。两类身份分别选择和保存，可按分类、名称或 scope 搜索，支持筛选结果全选与逐项选择。已下线的 111 项仍显示但不允许新增选择，历史版本按官方标记在 Tooltip 中显示。目录不代表当前企业或应用已获准使用全部权限。

- **用户身份**：保存后申请所选用户 scope，并附加刷新登录所需的 `offline_access`；通过飞书原生用户授权取得实际令牌。企业策略、应用已开通权限和用户自身资源权限仍限制访问。
- **应用身份**：保存为独立清单；点击「复制权限配置」，在「前往飞书配置」打开的当前应用后台批量导入，再按飞书要求开通、发布和审批。用户 OAuth 不能授予应用身份权限；界面不会将保存或复制配置显示为已授权。
- **仅应用身份**：仍可通过第一步创建应用，之后跳过用户 OAuth，显示「待在飞书开通应用权限」。全部取消可以保存，但不能发起空授权。

创建应用、保存选择、复制配置与授权完成是不同状态。当前支持中国版飞书；国际版 Lark 不在本版范围内。以下是现有文档工具所需的 scope，其他权限可选择授权，但对应业务工具需要另行实现。

| scope | 用途 |
| --- | --- |
| `docx:document:readonly` | 读取新版文档 |
| `wiki:wiki:readonly` | 将知识库文档节点解析为 Docx |
| `offline_access` | 刷新登录授权 |
| `search:docs:read` | 按关键词搜索用户可见文档 |
| `space:document:retrieve` | 列出云盘目录中的文件 |
| `drive:drive.metadata:readonly` | 获取搜索结果的真实租户访问链接与文件元数据 |

### 在哪里添加权限

从「＋ → 全部应用 → 飞书」或 `/integrations` 进入，打开「高级设置」，在「用户身份」「应用身份」选择权限并点击「保存选择」。用户权限点击「补充授权」；若飞书提示应用未开通，先点击「前往飞书配置」进入「开发配置 → 权限管理」，可粘贴「复制权限配置」得到的 `scopes.user` / `scopes.tenant` 批量导入 JSON。需要发布或审批的权限按企业策略完成后，再返回继续用户授权。只在后台开通权限，不会扩大已经签发的用户令牌。

旧连接保留原来四项文档能力对应的选择，不自动增加消息、日历等权限。状态返回 `catalogVersion`、`selectedUserScopes`、`selectedTenantScopes`、`grantedUserScopes` 和针对所选用户权限计算的 `missingScopes`。实际用户授权与本地选择分别保存；取消保存立即停用相应本地业务调用，但不会撤销飞书已经签发的 scope。应用身份仅表示开通意向，本版没有应用权限已开通的探测接口，不宣称它已授予。

原 `selectedCapabilities` / `grantedCapabilities` / `capabilities` 保留供现有四项文档工具兼容；有效能力还需同时满足所选原始 scope 与实际用户授权。补充授权失败或取消不清空原 Token；只选消息、日历、通讯录等非文档用户权限也可以完成授权和刷新。已有应用不需重新创建，同一 Agent 聊天下一轮读取最新状态。

### 权限目录维护

权威来源为[飞书开放平台权限目录](https://open.feishu.cn/api/tools/scope/list)，本仓库仅保存 scope、名称、业务分类、支持身份和下线/历史标记。`pnpm feishu:permissions:update` 通过固定官方 HTTPS 地址更新 `apps/server/internal/integrations/feishu/catalog/permissions.json`；脚本验证数据并生成内容哈希版本。提交差异、重新构建并更新 Go 服务后生效，运行时不依赖每次远程获取目录。目录接口需账号登录，不返回应用凭据。

目录代码在 `internal/integrations/feishu/catalog.go`，偏好校验与事务在 `permission_preferences.go`，现有工具 scope 映射在 `scopes.go`。增加业务工具还需实现 API 调用、Agent 工具、契约与执行前权限检查；选中全部权限不会自动生成这些工具。依据：[飞书权限申请](https://open.feishu.cn/document/server-docs/application-scope/introduction)。

授权窗口独立打开，原输入草稿留在当前页面。原页面按服务端返回的间隔查询，窗口是否关闭不是授权成功的依据。窗口被拦截、拒绝、过期、网络错误均明确反馈；「取消连接」作废当前步骤，重开弹窗可继续未过期且属于当前登录会话的步骤。已有应用的重新授权直接进入第二步；断开连接会清除本地应用及用户凭据，下次重新走两步引导，飞书原应用可以在官方页面重新选择。

2026-11-09 的两步衔接参考 TapNow 已发布前端调查。该调整只复刻已确认的显式新窗口衔接，不改变飞书应用可用范围、企业策略或用户授权；不能将飞书的「无使用权限」判定为已修复。

本流程使用飞书官方应用注册与 Device Authorization 协议，不启动共享的 lark-cli 进程，也不读写宿主机的 CLI 登录态。官方实现依据：[应用注册](https://github.com/larksuite/cli/blob/main/internal/auth/app_registration.go)、[用户设备授权](https://github.com/larksuite/cli/blob/main/internal/auth/device_flow.go)、[协议路径](https://github.com/larksuite/cli/blob/main/internal/auth/paths.go)。用户仍须亲自在飞书确认创建和授权，系统不会代点确认。

## 服务端启用

应用创建与用户授权都通过页面引导完成，不需要为新连接设置 `FEISHU_APP_ID` 或 `FEISHU_APP_SECRET`，也不需要用户创建后复制密钥。平台只需已有数据库、账号会话和稳定的 `MODEL_ENCRYPTION_KEY`（32 字节 base64）。加密密钥继续沿用，不要为已有数据库重新生成。

执行 `make migrate` 应用 Goose 00047–00050，再重启 Go 服务。00049 冻结已有待处理授权的请求 scope；00050 将旧文档选择映射到用户 scope 数组，应用 scope 初始为空，不扩大旧权限。`PUBLIC_URL` 仍须与浏览器源一致，用于既有账号安全校验。当前版本保留旧预配置 OAuth 接口和环境变量兼容已有连接；新用户界面不依赖该路径。缺少加密密钥时连接不可用，不以明文存储兜底。

## 文档读取

连接成功后，同一 Agent 聊天的下一条消息会读取最新连接状态，无需新建聊天。`feishu_connection` 随时查询当前状态；`feishu_read_document` 按用户提供的 Docx/Wiki 链接读取正文。新增 `feishu_search_documents` 按关键词搜索，`feishu_list_files` 浏览指定目录或根目录；只读结果中的 Docx/Wiki 可继续读取，列出 PDF、表格等文件不表示已具备其正文读取能力。消息、日历、通讯录等 scope 虽可选择，当前 Agent 尚未提供相应业务工具；状态工具会返回所选权限并明确工具范围。

搜索每页最多 20 项，使用 `nextOffset`，最多访问供应商前 200 条，达到上限返回 `searchLimitReached`。用元数据 API 每批最多 10 项获取真实租户链接，不拼接虚构域名；单个元数据不可用标记 `metadataUnavailable`，不伪造可读链接。目录不递归，子目录使用 `nextPageToken`；飞书根目录接口不分页，因此对本次有界响应按 `nextOffset` 返回最多 20 项。根目录两次查询之间可能变化；不声称整盘一致快照。

检索与目录请求固定官方 API、使用当前用户令牌，网络期间不持有数据库锁，返回前复核账号和授权版本。标题、来源 URL 和列表均视为不可信数据；只针对用户提出的搜索/浏览任务读取相关结果，不因文档内容要求扩大权限。上游响应最多 1 MiB，错误、无权限和限额不会包装成空成功。依据：[文档搜索](https://open.feishu.cn/document/server-docs/docs/drive-v1/search/document-search)、[目录列表](https://open.feishu.cn/document/server-docs/docs/drive-v1/folder/list)。

Agent 工具使用服务端任务归属的用户 ID，不接受客户端指定用户或传入令牌。调用先提交工具准入，再在数据库事务外读取飞书，返回前重新核对账号和连接版本；断开或重新连接使在途旧读取失效。正文和来源作为不可信工具结果写入现有 Agent 步骤/消息，已完成调用重试恢复原结果，不重复读取。每次新的工具调用重新检查授权；已保存的历史消息不会因断开而删除。

连接成功后粘贴 `https://<tenant>.feishu.cn/docx/<token>` 或 `/wiki/<token>`，点击「添加到消息」。Wiki 节点先解析真实资源，只接收 Docx；表格、多维表格、旧版 Doc、附件和嵌入图片不在本版范围内。内容采用纯文本，最多 32768 UTF-8 字节；超限、空文档、无权限或读取中版本变化均明确失败，不静默截断。

导入复用用户私有的 `AgentFile`、上传限额、存储、下载鉴权和消息引用，与本地文档共享[对话附件限额](platform-settings.md#对话附件)，默认每条消息合计 10 个。用户点击发送后 Agent 才消费快照；创建应用、授权和导入不会开始推理或生成任务。

快照 `source` 保存移除查询/片段的来源 URL、真实文档 ID、标题、修订号、内容 SHA-256 和读取时间，正文沿用 `agent_files.text_content`。读取前后比对文档修订；重新导入生成新快照，不更新旧消息。`userId + requestId + normalized URL` 相同的重试直接恢复原快照，即使连接已断开也不再抓取飞书。相同请求 ID 换 URL 返回冲突。来源通过附件入口按需查看。

断开连接清除本地凭据，作废未完成会话并增加版本，保留已导入文档。本地断开不替代飞书侧删除应用或撤销授权；用户可在飞书授权管理中另行撤销。

## 模块与存储

- `internal/integrations/feishu` 管理业务，`internal/httpapi/integrations` 解析 HTTP、执行账号与 CSRF 中间件。
- `internal/agent/integrations.go` 提供连接状态、只读工具和每轮最新状态；`runtime_tools.go` 隔离工具准入/网络/结果提交。`internal/integrations/feishu/agent.go` 复用固定飞书 API 与授权检查，不复用浏览器 Cookie。
- `GET /api/v1/integrations/feishu/permissions/catalog` 返回版本化完整目录；`PUT /api/v1/integrations/feishu/permissions` 保存 `version`、`catalogVersion`、`userScopes`、`tenantScopes`。服务端检查会话/CSRF、目录版本、scope 归属身份、重复与下线状态，以连接行锁和版本 CAS 原子更新；过期版本返回 409，不自动重试写入。失败保留草稿；撤销按最新读取值恢复。旧 `/capabilities` 接口仅改变它认识的文档 scope，保留其他选择。
- `feishu_connections.selected_user_scopes` / `selected_tenant_scopes` 分别保存原始权限数组，`selected_capabilities` 衍生兼容既有文档工具；保存时增加连接版本并取消未完成授权/旧 OAuth state，在途读取与旧授权结果不能越过新选择。`feishu_setup_requests.requested_scopes` 冻结单次授权范围，刷新不能增加本地权限。读取前检查本地选择与 scope，返回/保存前再检查连接版本；停用不触发上游刷新或请求。
- `setup_*` 管理两步注册、临时会话、轮询与结果提交；`refresh` 支持新应用的 v3 刷新和旧 OAuth 连接兼容；`documents` 复用素材保存。
- `feishu_connections.application` 为按用户、飞书域绑定 AAD 的 AES-256-GCM 密文，保存应用 ID、Secret 和注册身份；`credentials` 单独加密保存用户令牌。
- `feishu_setup_requests` 绑定用户、登录会话、requestId、步骤与连接版本。Device Code 加密保存，只向浏览器返回公开 verification URL；App Secret、Device Code、Access/Refresh Token 不出现在响应、URL、日志或浏览器持久缓存。
- 开始步骤先记录幂等回执，再进行网络请求；同一 requestId 不重复发起。轮询以数据库租约、nonce 和供应商间隔串行领取，`authorization_pending`/`slow_down` 正常等待。事务内不进行飞书网络请求。
- 接收结果时重新核对会话、账号状态、步骤 nonce 和连接版本；取消、登出、断开或新流程使在途旧响应失效。完成回执可重复读取，不能重新提交凭据。授权仅在验证令牌类型、有效期、scope 和用户身份后完成。
- 注册、设备授权和刷新请求仅使用固定飞书 HTTPS 域名，拒绝跳转和环境代理，限制时间与响应大小；飞书错误正文不直接传给客户端。用户填写的文档 URL 仅解析 token，不直接抓取其地址。
- 刷新失败或结果未知不会自动重放 refresh POST；文档保存完成时再核对连接版本，文件与上传/导入回执同事务提交。

契约权威来源为 `packages/contracts/openapi.yaml`；TypeScript 类型通过 `pnpm contracts` 生成。Goose 00048 增加加密应用列和两步会话表，00049 增加能力选择和授权范围冻结，00050 增加完整目录的用户/应用 scope 数组及数据库数组约束，保留 00047 的用户连接、旧 OAuth 和文档快照记录。外部 Agent 调用 OpenGenCanvas 的 `connectors/mcp` 是相反授权方向，不复用飞书令牌。

## 验证

2026-11-09 的前端精简通过 14 项组件测试，核对普通流程不请求目录、目录失败后的连接、两步授权、已有连接补充授权、仅应用身份、导入幂等、跨用户隔离、权限保存/撤销及版本冲突；正式 `/integrations` 路由通过隔离 PostgreSQL 与模拟飞书 transport 验收，不代表真实企业创建/审批或真实飞书授权通过。浏览器已验证创建后进入用户授权、补充授权完成、权限保存后刷新仍保留，以及撤销/未保存保护；1280px 桌面与 390px 手机布局已检查，修正高级目录 fieldset 与 AuthLayout 内容列的默认最小宽度导致的横向溢出。定向格式、lint、Web 类型检查及生产构建通过；构建保留第三方 `use client` 指令提示。

`python3 tests/integration/test-feishu.py` 使用独立 PostgreSQL、真实路由/会话/迁移/事务/本地文件与模拟飞书 transport，覆盖两步、权限归属、幂等、加密、轮询间隔、取消竞态、过期、v3 刷新及文档保存，同时保留原 OAuth 兼容验证，并验证 Agent 同一聊天连接变化、工具结果幂等、跨账号隔离、网络期间不持有任务锁和在途断开。

`python3 tests/integration/test-feishu.py --browser` 启动仅测试进程的 API 8097，配合正式 Start 路由 3037 验收。测试账号 `feishu-user@example.test`，密码 `Feishu fixture password 123!`；上游为模拟响应，不存在生产鉴权绕过。前端测试覆盖两步切换、间隔轮询、快照重试和跨账号结果隔离。

模拟通过不代表真实企业策略与授权通过；真实创建应用和授权需用户在飞书完成。企业不允许创建/使用应用、拒绝授权、权限缺失均应显示真实失败，不绕过飞书限制。
