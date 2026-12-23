# 精准读取与局部生成验收（2026-10-30）

## 范围与证据

- 默认 canvas_get_state 优先本轮图片引用、其次选区；只扩展一层直接关联及选中容器成员。显式 all 保留 100 节点分页。模型接收的内容缩小，服务端布局碰撞检测仍看完整画布。
- 单张动作发送结构化 followup，来源、终态、模型修订与原画布由 Go 验证；接受时冻结来源输入。只创建一个新结果，不改原节点，不重跑整组，不自动重发未知生成。
- OpenAPI/生成类型同步；使用现有 Run JSONB 和加密快照，无结构迁移。

## 验证

- 单元测试验证一层引用不会扩散到二层或无关节点、重复选区去重、已删除节点不回退全图、选中容器直接成员；前端验证可操作终态与具体请求 ID 绑定。
- 真实隔离 PostgreSQL + River + Node/Pi，模拟供应商 HTTP：161 节点画布先读取选中 1 个，再显式读取全图 100 + 61；保持精确 nodeIds 查询。
- `TestAgentMediaIntegration/single_output_followup` 覆盖 redo/revise/retry：跨用户/会话拒绝，处理中/归档中/结果未知拒绝，来源成功与失败的模式约束，一次只接受一个输出，批量调用及普通画布修改拒绝，重试/重做原输入保留，修改仅改变提示词，普通审批、重复确认幂等、素材归档与正式画布保存，所有旧节点不变，后续会话默认值不继承局部范围。失败/未知状态通过隔离库设置模拟，生成、审批与保存使用真实业务链路。
- 浏览器正式画布路由，使用真实历史四张成图：第二张菜单→修改→输入框焦点与“第 2 张”范围标记，未点击发送或批准，未发真实付费请求。截图 `.runtime/agent-local-output-20261030/selected-second.png`。
- 日志：`.runtime/agent-local-check.log`、`.runtime/agent-local-integration.log`。不把模拟供应商的成功当作真实模型理解/真实出图验收。

最终检查：`pnpm format`、`make check` 通过（前端 61 个测试文件、309 项测试，Agent runtime 测试及构建，Go test/vet）；隔离数据库完整 `TestAgentMediaIntegration -race` 通过，redo/revise/retry 三条生成保存链路均通过。浏览器确认单张操作入口点击区域均为 32×32px。
