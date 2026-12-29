# Agent 失败接续与记忆写入验收（2026-11-09）

## Astra 工具请求被拒绝

2026-12-29。本机两次普通问候均在第一步收到 HTTP 400。两条模型调用和对应整轮订单均已释放，实扣为零。即使用户只问候，主 Agent 也会声明可用工具。用一条固定短文本和一个内置工具定义复现，官方 GPT-6.3 Astra 在 Chat Completions 下分别拒绝默认和低思考强度，错误参数均为 `reasoning_effort`。

仅对官方 Astra 且带函数工具的请求使用 [Responses API](https://developers.openai.com/api/docs/guides/migrate-to-responses)。按实际派发渠道适配输入，保留已选择的思考强度和可见工具。使用 `store=false`，后续工具步骤从同一轮的加密快照取回上游返回的加密推理项。前端和 Node 运行时不接收这些私有项。收到终态后才交付完整工具参数，沿用原有权限检查和用量结算。

- 静态检查通过 Go 格式、Agent 包的 `go vet` 和改动文件空白检查。
- 构建通过本机服务端程序构建。本次未改前端。
- 本地 [单元测试](../../apps/server/internal/agent/astra_test.go)覆盖渠道隔离、图片输入、思考强度、工具结果、截断、流式文本与缓存用量。[集成测试](../../apps/server/internal/httpapi/__test__/astra_agent_test.go)使用隔离 PostgreSQL、真实 River 和 Node，通过正式 HTTP 创建运行，模拟上游请求一次模型列表工具并读回结果，第二次调用返回文本，私有项未出现在会话详情中。可用 `CREDIT_EXECUTION_CHECK=AgentAstraIntegration python3 tests/integration/test-credit-execution.py` 复验。
- 真实供应商共三次短请求，前两次复现拒绝。第三次通过项目的请求和流式响应转换，带相同工具定义收到 HTTP 200、正文 OK、输入 480 Token 和输出 5 Token。未发送用户历史，未执行真实工具。真实渠道仅验证短请求，完整工具往返使用模拟上游。
- 本机确认队列空闲后更新 8088 API 和 Worker。Chrome 从 3030 登录并读取两款模型的实际报价，预占均为零。浏览器在创建运行前拦截提交，未新增付费请求。未部署线上环境。

## 变更

- 同会话失败、取消、中断、受阻及结果未知的历史轮次，生成不含私有思考或可执行工具调用的历史数据消息，带入原需求、附件文字与当前已确认回执。来源限定账户/会话；支持压缩边界，原始消息不修改。
- 「准备继续」恢复来源轮次、图片/文档引用、顺序、技能和模型选择，只准备草稿。旧模型选择转为明确候选数组，不扩大选择范围；技能修订或目标画布变化时要求核对。
- 业务完成后的记忆写入失败保持独立回执，`run.memoryWrite` 仅从既有 add 回执投影。记忆失败与业务完成分别显示；辅助写入超时不覆盖已完成业务的结果。未知计费请求不自动重试，没有结构迁移。

## 实际验证

- `python3 tests/integration/test-agent-recovery.py`：HTTP 场景通过；首次新增压缩夹具因同时创建两个活动轮次，被真实数据库唯一约束拦截。修正夹具创建顺序后，`--memory-only` 通过。
- HTTP 使用正式路由、隔离 PostgreSQL、真实 River 入队和 Pi 子进程，供应商 HTTP 模拟。覆盖保存草稿后 429 失败、接续时携带原需求与草稿 ID、读取原草稿、拒绝其他账户、重复提交/执行不增加外呼；实际 Mem0 写入外呼未知时业务成功、记忆 failed、无自动重试。
- 私有业务包真实 PostgreSQL 验证五种失败终态进入上下文、不重放未完成工具及私有思考、压缩边界与摘要恢复、跨账户拒绝、保留原始消息，以及执行上下文失效后的记忆失败回执和任务完成。
- `TestExecutionDeadlineAfterCompletedWork` 通过：已完成业务保留成功，实际业务超时仍返回 timeout。
- Web 三个定向测试文件共 11 项通过；Web TypeScript、定向 Oxlint/Oxfmt、Go 格式、仓库 Go 可读性基线检查以及 `go vet ./internal/agent ./internal/httpapi/__test__` 通过。
- `--browser` 使用隔离后端 18191、Web 3037，经正式 `/login` 和 `/agent?session=…` 路由验收。实际看到「任务已完成，记忆写入失败」；点击「准备继续」只填入对应轮次的草稿，仍保留已有两轮和草稿，未自动发送。截图在忽略目录 `.runtime/agent-memory-completion.png`、`.runtime/agent-recovery-draft-final.png`。

日志在 `.runtime/agent-recovery-tests.log`、`agent-recovery-memory-tests.log`、`agent-recovery-browser.log`、`agent-recovery-go-lint-final.log`。临时数据库和浏览器已清理，未操作现有业务数据。

## 边界

没有执行真实供应商付费验证、全量回归或生产构建，未重启现有业务服务。网页画布写入仍依赖原页面租约与保存桥接；退出页面不停止后台执行，但可能等待审批/画布保存。重新进入后按原回执恢复；外部 MCP 自动执行沿用服务端保存。此次未改网页运行的画布写入归属。

## 技能请求被拒绝后的重发

2026-12-10，H0e / H5。画布 Agent 选择「角色身份与资产工作室」后，第 4 轮首次推理和第 5 轮续写都收到 HTTP 400。网关两次指出 `skill_capabilities` 参数不合法。无参数工具的 `properties` 序列化为 `null`，现统一输出空对象。原「准备继续」只生成续写草稿，重复发送无法解决参数错误。

- 只有明确拒绝的首个模型步骤、没有其他步骤、允许新运行且结果确定时，普通请求才提供「重新发送原请求」。点击后沿正式提交入口创建一轮，复用原文、引用、技能与模型，重新核对会话和画布，沿用较严格的媒体审批模式。旧版生成的继续指令提示回看对应轮次。已有进度时仍可填写继续指令，未知结果只核对。
- 静态检查通过 Web 类型检查、改动文件格式和 Lint。Go 回归 `TestSelectedSkillToolParametersOnWire` 修复前失败、修复后通过。Agent Go 包及 Web Agent、画布导演共 272 项前端测试通过。
- 构建通过 Web 生产构建和 Go 服务构建。
- 隔离 PostgreSQL、真实 River 和模拟上游验证了实际请求中的空对象、空必填数组与禁止额外参数。Chrome 经登录、画布及独立对话选择同款技能，模拟拒绝和后续成功。刷新、旧续写提示、390px 界面、单击只发一次、原需求和技能一致、独立草稿保留均通过。本机证据位于 `.runtime/skill-retry/`。
- 本机 3030 已提供新交互，8088 API 和 Worker 已重启并通过就绪检查。为兼容本机迁移 157，使用临时 Go overlay 保留原服务功能，仅加入参数修复。修复前对照构建与旧二进制 SHA-256 一致。未应用无关的 158 迁移，未代发用户请求，未验证真实付费供应商或线上部署。

## 工具定义校验

2026-12-10，H0e。此前 Pi 在模型提出工具调用后核对实参，Go 再检查授权、参数解码和业务约束。发送给模型的工具定义缺少通用检查。Go 的空映射若为 nil，序列化会得到 `null`，这让无参数技能的 `properties` 无效。

- `tool_schema.go` 对实际序列化的参数使用内置 JSON Schema 2020-12 元模式进行离线校验，并检查函数名称、重名和根对象类型。校验范围是通用结构及上述函数约束。供应商专属限制、引用可解析性和业务语义仍需分别验证。
- 受理前失败返回 HTTP 422 和 `agent_tool_schema_invalid`。网页保留输入并显示卡片。派发前再次检查当前工具集，覆盖已排队任务和子任务。错误日志定位工具与字段路径，不输出完整定义、参数值或密钥。已有未知执行结果仍优先核对。
- 静态检查通过 Go vet、Web 类型检查和改动文件的格式及前端 Lint。Go Agent 包测试和 273 项前端测试通过。Web 生产构建、Go 当前工作区及本机兼容版本构建通过。
- 运行验收使用隔离 PostgreSQL、真实 River 和模拟上游。测试专用 Go overlay 将 `skill_capabilities.properties` 设回有类型的 nil 映射。Chrome 经登录和正式 `/agent` 入口选中同款技能，收到 422，输入保留，无重发按钮。会话、运行、上游请求、渠道尝试和计费记录增量均为零。撤去故障后原输入返回 202，队列执行成功。另用 `TestInvalidFrozenToolStopsBeforeModelStep` 验证无效的历史插件定义在派发前停止，未新增模型步骤，恢复动作为 none。
- 上下文压缩集成回归通过。本机已在迁移 157 的兼容版本上启用校验，重启 API 和 Worker 后经 3030 验证服务就绪及前端错误分支。本机证据位于 `.runtime/schema-check/`。未使用真实付费供应商，未部署线上。
