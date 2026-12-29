# Agent 富输入验收（2026-10-27）

## 对话附件策略

2026-12-16。之前勾选图片理解后必须填写张数，输入框和服务端都在第 5 个文档拒绝引用。现可在「资源与运行策略 → 对话附件」设置默认值，在「渠道与模型 → 模型与协议」分别覆盖。见[管理步骤](../channel-offers.md#对话附件)。

| 范围 | 验收结果 |
| --- | --- |
| 静态检查 | 管理后台、Web 的 TypeScript 检查、仓库前端 Oxlint 和涉及的 Go 包 `go vet` 通过。`node scripts/repository-policy.mjs` 仍报告现有 `apps/server/internal/httpapi/media/thumbnails_test.go` 位置不符合规范，本次未移动该文件。 |
| 构建与单测 | 管理后台和 Web 生产构建、服务端 `go build ./...` 通过。管理后台 27 项、Web 981 项及模型、策略、资产、Agent、积分 Go 包测试通过。 |
| 隔离 PostgreSQL | `TestPlatformPolicyStorageIntegration` 验证越权、非法范围、持久化、版本和审计回滚。`TestAgentComposerIntegration/attachment_policy` 验证独立覆盖、动态继承、DOCX 原文件大小、已上传文档、合计超限、重复引用、超限请求无运行记录，及预算试算按所有者读取文件大小。 |
| 管理后台 Chrome | 从 8 张、10 个、20 MB、50 MB 改为 6 张、9 个、18 MB、48 MB，刷新回读。新建渠道、配置 LLM、清空覆盖、保存草稿、继续配置、试算与上架。再将平台图片调为 7 张、文档调为 10 个，公开目录读到 7 张和渠道覆盖的 5 个，未重新上架。 |
| Web Chrome 与真实队列 | 在 `/agent` 上传 10 个 TXT，菜单显示 10 / 10。试算携带 10 个文件 ID。第 11 个 MD 在上传前拒绝。正式发送返回 202，真实 River、Node 运行时和模拟上游完成回复。此界面用例使用未定价的模拟计费模型，预算接口按预期返回 422。 |
| 定价与扣费 | `TestAgentMeteredCreditIntegration` 通过上传入口保存 MD，用已定价模型试算及执行，核对预占、模拟供应商 Token 回执、扣费与钱包。`TestLogicalAgentIntegration`、`TestAgentEnforcedCreditIntegration`、`TestAdminModelTrialIntegration` 和 `TestProviderPricingIntegration` 通过。 |
| 启用边界 | 只在临时服务和隔离库验收，未修改现用数据库、重启现用 API 或调用付费供应商。与同版 API、Worker、管理后台及 Web 一起启用。无需新增数据库迁移。 |

## 自动检查

- `pnpm format`、`pnpm check` 通过：Oxlint、TypeScript、Web 182 项测试、Agent runtime 3 项测试和生产构建。构建存在现有第三方包的 `use client` 指令警告。
- `go test ./...`、`go vet ./...` 通过。
- 新增序列化/恢复测试验证文字、图片、文件往返、去重编号、独立技能标签、字面占位符及非法恢复 ID；提交恢复保留原始资源和技能修订。
- Go 文档测试使用实际 TXT、Markdown、DOCX ZIP/XML 与带文字 PDF，验证提取及坏格式、超限、空文本、取消拒绝；视觉配置测试拒绝缺少能力依据及不兼容的配置。

## 真实数据库与运行时

独立 PostgreSQL 数据库运行 `TestAgentComposerIntegration`，最新日志 `.runtime/agent-composer-db-final.log`，通过。测试使用真实 Goose 迁移、GORM、存储、River、Agent Node runtime、HTTP 路由及鉴权；供应商 HTTP 是模拟 transport。

覆盖：

- 独立图片及 TXT/DOCX 上传；同请求重放保持相同资源；同 ID 改文件返回 409；坏 PDF 返回错误，不留下文件；其他账户无法读 metadata、下载或提交他人资源。
- Agent 请求同事务写入消息、运行、队列；同 requestId 只产生一个作业。注入 River 入队失败后运行整体回滚。
- 带节点引用只接受归属画布内相同素材的图片，伪造节点返回冲突。
- 模型接受后将公开视觉能力改为关闭，已接受运行仍按加密快照发出实际 JPEG 像素；后续文本模型不发送像素。配置保存不调用供应商。
- 模拟上游实际解码了 Go 发出的图像，验证最长边不超过 1024；提取的文档文字真实进入请求。公开响应不含 base64 像素或凭据。
- Agent 实际调用 `ogc_create_media`，生成提案按消息中的两张图片顺序保存 `inputAssetIds`，处于待确认状态，没有在审批前创建生成任务。

既有 `TestAgentMediaIntegration` 使用另一独立数据库回归，通过；日志 `.runtime/agent-tiptap-media-regression.log`。保留原审批、任务提交与画布行为。

## 浏览器

正式 Start 路由 `/agent` 与 `/canvas/5740c26a-7820-44c8-96e6-4cc16712948f`，前端 3134、Go fixture 18195，独立数据库 `opengencanvas_auth_test_agent_composer_ui_20261027`。

1. 独立输入框上传图片、TXT、PDF 和 DOCX，均显示缩略图/文件标签。切换技能至海报设计后保留已有内容并更新技能块。
2. 上传损坏 PDF 显示解析错误，发送禁用，提供显式重试和取消；取消后原三份文档和图片保留，坏文件未落库。
3. 在浏览器让一次 Agent POST 的成功响应丢失，保留 requestId `15bd8b7b-704a-4643-bbf9-c9dd18953519`。刷新后按原请求查询恢复会话，数据库只有一条运行，状态 `succeeded`；历史恢复图片、三个文档、技能及用户文字，没有第二次计费请求。
4. 画布浮窗通过 `@` 选择已有图片，再从 Agent 上传另一张图片，验证真实创建并保存第二个节点。最终消息冻结两个正确 nodeId/assetId，包含画布上下文，模拟运行成功。
5. 切换到文本模型会出现“当前模型不支持看图，图片仅供生成参考”，切回视觉模型后提示消失。
6. 390×844 视口中 Agent 面板位于 x=12…378，页面无横向溢出；上传/引用/模型/技能控件可访问。未使用实体触屏设备。
7. Agent 面板的 axe 扫描为 0 violation、2 类 incomplete（既有 Select 的关闭列表引用、页面层级上下文）；不是全站可访问性结论。结果 `.runtime/agent-composer-a11y.json`。

截图：输入、历史恢复、画布、窄屏。

## 验证边界

真实数据库、队列、上传、文档解析、浏览器和本地存储均已验证；模型供应商使用模拟响应。没有真实凭据付费看图/出图验证，没有新增生产鉴权绕过。扫描型 PDF 自动 OCR、旧 `.doc`、多技能并行执行均未实现；现有会话固定单一技能的规则保持不变。

本机主开发环境已执行 `make migrate`，重新构建 Agent runtime 并重启 8088 Go API/River。新增附件路由在未登录时返回 401；前端仍使用 3030 的正式开发入口。其他环境升级仍需同步迁移及更新三个应用。

## 图片数量与排序补充验收（2026-10-27）

- `pnpm contracts`、`pnpm format`、`pnpm check` 通过（192 项 Web、3 项 runtime 测试；生产构建）。`go test ./...`、`go vet ./...` 通过。日志：`.runtime/agent-order-check-final.log`、`.runtime/agent-order-go-test-final.log`、`.runtime/agent-order-go-vet-final.log`。
- 新增前后端回归覆盖完整排列校验、重复引用编号、排序不移动句子内标签、新增/删除资源、旧消息兼容和原请求恢复。平台图片保护上限 32，模型的实际限制可更小。
- 独立真实 PostgreSQL `opengencanvas_auth_test_agent_order_final_20261027` 的 `TestAgentComposerIntegration` 通过（`.runtime/agent-order-db-final.log`）：真实 Goose 00023 将旧视觉配置迁移为 4、文本为 0 并更新版本；配置非法 0/33 拒绝；视觉模型从 2 改为 1 后新请求拒绝且不留运行，已接受双图任务仍按快照执行；文本模型未选生成模型时拒绝图片、选择 Seedream 后接受 4 张而拒绝 5 张；归属、队列原子性及请求重放继续通过。
- 模拟供应商解码实际 JPEG，识别蓝/橙两图：原始标签位置不变、`imageOrder` 反转后，模型看到蓝→橙，生成提案也保存蓝→橙；同 requestId 修改顺序返回 409，错误排列/文本返回 400。继续同一会话时，总图片预算保持 2，历史图片不会叠加为 4。公开历史存储顺序、不包含像素或凭据。
- 浏览器正式 `/agent` 路由，前端 3134、Go fixture 18195、真实数据库 `opengencanvas_auth_test_agent_order_ui2_20261027`：上传两张图片；鼠标拖动、空格/方向键排序、菜单“向后”都更新缩略图和行内编号；重复引用仍共用同一编号。切到单图模型保留全部草稿并禁用发送；切到文本模型未选生成模型时禁用发送，选 Seedream 后恢复。390×844 窄屏与 1280×900 桌面实测；未使用实体触屏。
- 浏览器提交 `0ab640da-41c6-42a2-9a07-1be6b79d8ecc` 成功，真实数据库及历史显示 `[image 2][image 1] [image 2]`，资源顺序为 `c4b199e8-c5c6-4a39-9745-203626f99b08`、`9c623072-660f-4b11-a2de-d39e6784d942`，重复标签未增加资源数量。
- 截图：排序、模型上限与窄屏。
- 主开发环境已执行 `make migrate` 并重启 Go API/River；未登录模型接口返回 401。供应商仍为模拟验证，没有真实付费模型调用。
