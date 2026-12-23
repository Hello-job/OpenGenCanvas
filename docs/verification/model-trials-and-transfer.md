# 发布前试运行与跨环境迁移验收

2026-12-03。配置、上限、恢复和部署见[渠道接入](../channel-admission.md)。

## 本地实测

- 本轮隔离 PostgreSQL、River 与模拟供应商验证草稿试运行。普通账号被拒绝，超限回滚，同号复用只派发并扣费一次，修改输入返回冲突，已接受草稿保留历史且不会出现在发布列表。已通过异步语音表单提交、查询轮询与 WAV 归档。视频生成的参考音频已核对跨空间报价与接单拒绝、上游上传字节、归档和历史复用。Seedance 像素帧场景比较正式报价与无回执时的实扣，消费使用冻结公式用量。供应商网络均由模拟服务提供。
- Chrome 使用正式视频生成入口与普通测试账号，选择支持参考音频的渠道型号，上传 WAV、生成并等候归档，再复用原设置。可用 `tests/integration/generator-browser-flows.py video-audio` 对独立的视频夹具复验。

- `TestAdminModelTrialIntegration` 在独立 PostgreSQL 执行 Goose，使用正式 HTTP 路由、River 和本地素材存储。普通用户被拒，管理员超限、未确认、同编号异输入均不触发额外请求。未公开聊天和图片模型在确认后扣个人钱包，重复提交复用结果。聊天返回 0.01 USD 的 APIMart 请求日志，已核对账本。模拟 APIMart 查价和声明式图片提交分别核对 1K 默认型号与 4K 映射型号，再轮询、下载、归档并核对订单实际型号和回执。
- `TestChannelAdmissionPostgres` 覆盖两档选路和模拟。固定数字人拒绝映射。协议单测覆盖上传编码、错误、进度和金额解析。
- `TestProviderPricingIntegration/copy_pricing` 经过正式导出、预览、提交接口，覆盖普通用户拒绝、同时新建及合并、预览后冲突、事务回滚和独立售价与采购修订。迁移 143 后验证已提交批次恢复、重复恢复拒绝、恢复人记录、同一预览重复提交拒绝、恢复原启用状态、原本未定价及继承采购的状态、恢复后批量定价预览、聊天修订与售价重新绑定、导入后改价阻止覆盖。
- 正式 Chrome 打开 `/admin/providers`，选择停用图片型号，授权 0.2 积分并确认 0.123456 积分报价。队列完成后记录展示实际 4K 型号、同额实扣、0.02 USD 回执，归档素材返回 HTTP 200。另从该页面携价导出并重新导入，预览后新建停用渠道，核实两个型号可见已配置价格。另在 Chrome 重新导入携价渠道，打开迁移记录确认恢复，页面显示恢复人及时间，数据库核实新增型号归档且渠道仍停用。

按套件分别创建测试数据库。可用 `CREDIT_EXECUTION_CHECK=TestAdminModelTrialIntegration`、`TestProviderPricingIntegration` 或 `TestChannelAdmissionPostgres` 选择 `tests/integration/test-credit-execution.py` 中的对应套件。

## 验证边界

网络上游由测试传输模拟。浏览器导入在同一隔离环境回读格式 2 文件。合并和版本冲突在 HTTP 层验证。未逐个实测音频、视频、数字人及所有协议的付费试运行，未使用真实供应商凭据，未迁移或部署目标环境。
