# 模型网关与业务上架验收

2026-12-17 · 本地工作区，迁移 00162。测试使用专门创建的 PostgreSQL 14 实例，每组集成测试使用独立空库。服务端、浏览器和队列使用本地测试账号与模拟供应商。下列验证未连接现有业务数据库。

## 静态检查与构建

| 检查 | 结果 |
| --- | --- |
| OpenAPI 与客户端 | `pnpm contracts` 已重新生成类型。管理后台与 Web 的 TypeScript 检查通过，改动范围内的 Oxlint 通过 |
| 前端单元测试 | 管理后台 25 项、Web 982 项通过。覆盖积分单价精度、免费、表达式、销售策略、明确关联的同款型号分组 |
| 构建 | `pnpm --filter @opengencanvas/admin build`、`pnpm --filter @opengencanvas/web build`、服务端 `go build ./...` 通过 |
| 服务端静态检查 | `gateway`、`storefront`、`models`、`credits`、`httpapi/...` 和 `httpapi/__test__` 的 `go vet` 通过 |
| Go 可读性 | `pnpm go:lint` 仍报告 267 项，包含函数长度、复杂度和超长行。网关、业务目录及网关 HTTP 与基础传输包无报告项。未放宽基线 |
| 服务端全量检查 | `go test ./... ./internal/httpapi/__test__` 未全绿。`internal/agent/skills` 的 `TestDomesticResourceIntegrity` 报告 `mm-editable-product-motion-films/references/vendor-manifest.json` 与原始资源清单不一致。没有重写技能包或校验值。需数据库的场景另行验证 |

## 网关独立性

- `go list -deps ./internal/gateway ./internal/httpapi/gateway` 的依赖中没有 `credits`、`storefront` 或 `sales`。网关复用平台配置、管理员身份和数据库连接。
- [TestGatewayWithoutRetailPostgres](../../apps/server/internal/gateway/independence_test.go) 通过。事务内临时重命名 `retail_listings`、`model_price_books`、`model_price_revisions`、`credit_accounts`、`credit_entries`、`credit_execution_charges` 和 `commerce_orders`。验证连接、聊天与图片模型创建、请求准备、采购发布、版本冲突、历史采购读取与缺成本展示，结束时回滚。只注册网关 HTTP 路由，使用真实会话创建连接、写入采购价、查询连接、模型和采购目录。未登录访问网关返回 401，用户模型和积分售价路径返回 404。没有发送生成请求。
- [TestProcurementScopeAndMeter](../../apps/server/internal/gateway/procurement_test.go) 和 [TestFrozenProcurementUsesMostSpecificCostWithoutSale](../../apps/server/internal/credits/procurement_test.go) 通过。验证同优先级冲突、规格优先、视频参考动作、计量能力、禁止在采购表达式中填写钱包预占和采购快照序列化。
- [TestGatewayStorefrontIntegration](../../apps/server/internal/httpapi/__test__/channel_offers_test.go) 验证采购接口拒绝零售字段，普通用户无法查询后台售价版本。未配置售价时返回空版本，上架后返回对应的模型修订。

## 迁移与运行验收

| 检查 | 结果 |
| --- | --- |
| 旧数据 | `TestOfferCutover` 从 00160 依次升级到 00161、00162，每一步重复执行。对比积分账户（可用和冻结）、操作、分录、已支付充值订单、价格指针与修订的整行快照，结果一致。原有 4 个渠道绑定生成 4 个独立身份，仅满足条件的 1 个迁为已上架 |
| 供应商 | `TestProviderPricingIntegration`、`TestModelsIntegration` 通过。安装后无售价、无上架记录。模拟第二条安装失败时整批回滚。采购价独立维护，修改采购后试算仍使用原积分售价。覆盖无采购时的未知成本、模型能力变化、权限和删除影响 |
| 业务目录 | `TestGatewayStorefrontIntegration` 通过。普通用户不能访问网关目录或操作上架。测试同款绘图两个渠道分别收 2、5 积分，验证目录、报价、锁定的派发渠道和价格修订。拒绝旧版本和重复项，任一条失败没有部分写入。预览无价格落库。下架后直选不可用，网关仍启用 |
| 积分与任务 | `TestCreditsIntegration`、`TestCreditExecutionIntegration`、`TestResourceScopesIntegration` 通过。真实 PostgreSQL、River 和模拟上游覆盖团队授权、接单原子性、报价冻结、强制扣费、模拟计费与释放、失败和重试 |
| 对话结算 | `TestAgentBillingIntegration`、`TestAgentMeteredCreditIntegration`、`TestAgentGatewayCreditIntegration`、`TestAgentEnforcedCreditIntegration` 通过。覆盖动作独立定价、按 Token 计价、模拟 New API 用量回执和强制扣费 |
| 模型试运行 | `TestAdminModelTrialIntegration`、`TestRefreshProviderLogsIntegration` 通过。试运行用测试钱包与模拟回执。未访问真实付费供应商或支付渠道 |
| 账务与权限 | `TestPaymentsIntegration`、`TestCommerceProtocol`、`TestAccountsIntegration`、`TestChannelAdmissionPostgres`、`TestResourceScopesMigrationPreservesPersonalData` 通过。支付和回调使用测试数据 |
| 图像与声音 | `TestImageGenerationIntegration`、`TestImageReferencePricingIntegration`、`TestImageOperationsIntegration`、`TestRepaintIntegration`、`TestAudioGenerationIntegration` 和 `TestVoiceLibraryIntegration` 通过。夹具通过正式上架入口发布渠道，验证参考图、重绘、音频任务恢复和声音克隆 |
| 视频 | `TestVideoToolIntegration`、`TestVideoReverseHTTP` 通过。模拟上游覆盖按秒预估、按视频账单 Token 结算、按像素帧计算、参考音频、局部重做和取消恢复。生成 5 秒、参考 5 秒并开启声音的样例分别核对采购成本 5 元与销售金额 0.00775 积分（内部数值 7750） |
| 其他调用入口 | `TestAgentMemoryBillingIntegration`、`TestScriptTasksIntegration`、`TestDirectorTasksIntegration`、`TestStudioIntegration` 通过。记忆提取有模拟计费记录，向量化费用由平台承担。导演任务的可选外部沙箱子场景未启用 |

本轮分组运行 31 个顶层集成测试，均通过。使用[项目验收脚本](../../tests/integration/test-credit-execution.py)分别指定 `CREDIT_EXECUTION_CHECK=TestGateway` 和 `CREDIT_EXECUTION_CHECK=TestVideoToolIntegration`，附加的三组 `-race` 检查通过。脚本在独立网关测试前检查网关核心和 HTTP 包的完整依赖图。其余集成测试按包和入口分别运行，未启用全部扩展场景。

## 浏览器

通过本地 Chrome 登录管理后台，使用正式页面、Go HTTP 接口和隔离库。先从网关新建聊天模型，录入每百万 Token 输入 2 美元、输出 10 美元，随后直接切换至商业运营。示例策略为 7 人民币/美元、0.03 人民币/积分、加价 20%。确认预览分别为 560 和 2800 积分，上架后刷新核对。另验证已有售价的渠道上架、下架、两条渠道批量发布与 390 × 844 下预览后返回修改。

拆分后在 Chrome 复测新建模型、美元报价换算、上架、刷新、下架及 390 像素宽列表。打开已保存模型的试运行弹窗只请求该模型的售价修订和试运行记录，未读取整本售价表，未提交真实调用。单独追加每次 0.001 美元的采购项后，核对响应未包含积分字段，刷新后原积分售价保持不变。

上架列表 · 价格预览 · 批量确认 · 分档核对 · 手机列表 · 手机预览

本次没有执行目标环境升级、切换生产计费模式或部署第三方中转服务。升级前应对目标库备份副本执行[迁移与复核](../channel-offers.md#一次性升级与复核)，按现有账务数据另行对账。
