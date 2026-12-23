# 外部 Agent 自动执行验收（2026-11-03）

外部任务在一次初始 OAuth 授权后直接执行，不再逐项返回网页审批。Goose 00038 保留旧授权为 manual，新确认写入 automatic_execution；Go 在接受事务中冻结 execution_source=connector。普通网页任务的 manual/automatic 规则保持独立。

## 已通过

- `pnpm format`、`pnpm check`（格式、lint、类型、前端/运行时测试及生产构建）通过。
- `go test ./...`、`go vet ./...` 通过；数据库用例的真实运行单独列在下一项，不将无 TEST_DATABASE_URL 的跳过视为通过。
- `GIN_MODE=release python3 tests/integration/test-connectors.py --with-web-regression`：独立真实 PostgreSQL、Goose 全部迁移、River、Go/Node/Pi、文件归档，带 `-race` 通过，约 161 秒。供应商 HTTP 全部拦截模拟，没有真实付费调用。
- 同一进程回归原 `TestAgentMediaIntegration`：原人工审批、网页保存桥接、批量生成、未知结果及后续单张操作均通过。
- 新前端测试确认任务轮询不会把 canvasWriteOwner=server 的结果写回浏览器画布；原 page-owned 行为的现有用例继续通过。

## 外部运行的真实合同验证

1. 无网页执行普通文本画布修改，正式保存回执完成后才报告成功；外部运行返回 requiresOpenPage=false。
2. 单张图片、两张批量图片、视频均无需网页批准或保存。媒体任务、素材文件、canvas_nodes.data.assetId、last_task_id 和保存回执真实存在；MCP 返回素材标识和 saved=true。
3. 重复提交复用原 Run/队列任务，查询不生成；外部会话和任务仍按账户及授权隔离。旧 manual 授权不能创建新的自动执行 Run，也不能经刷新静默升级。
4. 浏览器持有有效租约时，不抢占、不写节点、不提交计费媒体任务，返回 blocked/external_canvas_conflict。
5. 生成期间通过正式页面租约和 batch API 修改提示词，晚到结果不覆盖新输入；原素材仍归档保留。
6. 生成期间通过正式 batch 删除节点，归档后不重建节点；原任务和素材保留。
7. 计费 POST 的未知结果进入 uncertain；查询及恢复不再次提交 POST，不报告成功。
8. 通过 PostgreSQL 触发器注入结果引用索引写入失败，验证事务回滚后画布仍未绑定素材。撤掉故障后原 River 轮询作业恢复保存，复用同一 Run、任务和素材，生成 POST 只有一次；事件游标与持久事件序列一致。
9. 同一测试服务中，普通网页 manual 任务仍等待批准且未提交生成，不被外部自动执行流程消费。

服务端执行器仍使用正式 canvas.Save、Execution、owner、lease generation、revision 和素材引用索引，不直接修改节点 JSONB。生成 Worker 仍只请求供应商、归档文件和素材；结果绑定是独立业务事务。短租约只覆盖写入，不在生成等待期间持有。

## 浏览器

在独立测试数据库及正式 Start 路由上，完成登录返回原 OAuth 请求、键盘选择画布、授权与真实授权码兑换。确认授权页显示「直接运行 Agent 和生成媒体（消耗额度）」及「直接修改并保存所选画布」；保存后的连接 automaticExecution=true 且 canvasId 为所选画布。

390px 窄屏无横向溢出。授权页 axe WCAG2A/2AA 为 0 violation、1 incomplete（共享 Select 关闭状态的 ARIA 引用需人工核对，沿用现有组件）；没有新增基础控件。截图在忽略目录 `.runtime/agent-connectors/automatic-consent-mobile.png`。

日志：`.runtime/agent-external-auto-check.log`、`agent-external-auto-regression.log`、`agent-external-auto-browser-api.log`。测试库由脚本移除，测试令牌不进入日志或浏览器持久存储。未更新现有业务数据库或重启原业务服务。

## 范围与部署

部署须显式执行 Goose 00038、重新构建并重启 Go/Web；旧连接需重新连接一次，随后具体任务不再网页确认。独立会话未选画布时只归档为账户素材；选定画布时自动入图。

首次连接的登录授权仍保留。外部客户端内嵌媒体预览、外部附件导入、品牌客户端一键打开和上架未在本轮实现。未用真实供应商付费验证，也未声明 Claude/ChatGPT 品牌客户端实连通过。初版全量数据库套件的历史失败记录仍保留在 [初版验收](agent-connectors.md)，本轮相关的连接器及网页生成回归均已通过。
