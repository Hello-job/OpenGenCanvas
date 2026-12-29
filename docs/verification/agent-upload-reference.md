# Agent 单独上传图片引用修复

2026-10-28。

## 问题

媒体准备提案创建的参考节点只带 `data.assetId`，前端恢复节点却需要只读 `result`。缺失元数据时，恢复出的节点为空；固定批次首次保存保留 ID，但随后差异保存把该引用清空，审批时 `imageInput` 报“引用节点尚无可用素材”。本地最新请求仍为 pending，没有提交生成任务，原上传素材记录仍在。

## 修改

- 操作 GET 响应复用 `canvas.NodeViews`，按账户补充创建节点的素材元数据。不修改数据库内冻结操作或权限。
- SaveController 在修改编辑器前核对资产 ID 与元数据一致；缺失即停止。元数据仅用于本地预览/恢复，发送固定批次前移除 result，保留原 requestId 与请求体 hash。
- 不修改已有画布节点、提案决定或生成授权，也不自动补发计费任务。

## 验证

- `make check` 通过；前端 225 项测试、运行时 3 项测试以及 Go test/vet、生产构建通过。日志 `.runtime/agent-upload-reference-check.log`。
- 前端回归覆盖带附件参考的批次、不可变请求、响应丢失后的原请求重试、保存期间编辑、刷新恢复、生成输入素材 ID，以及元数据缺失时禁止变更和保存。保存回应没有引发清空素材的第二次写入。
- 全新隔离 PostgreSQL、Pi 子进程、River 与模拟上游：`TestAgentMediaIntegration`（新增单独上传引用用例）、`TestRiverRoundTripAndRollback` 在 race 下通过。校验创建参考节点的授权元数据、跨账户拒绝、冻结批次无元数据、正式批次保存与回执重放、刷新素材恢复、生成任务输入绑定。原有媒体/画布事务、幂等与删除保护测试继续通过。日志 `.runtime/agent-upload-reference-pg.log`。
- 浏览器登录正式 localhost:3030 路由并读取实际画布；该画布由用户原标签持有租约，测试标签只读，没有接管或修改它。未做浏览器端新生成或真实供应商付费验证。

## 本地生效

确认 Agent/媒体无活动任务后保留原环境与工作目录，优雅重启后端为 `.runtime/opengencanvas-agent-upload-reference`，8088 健康接口返回 ready。前端由现有 Vite 服务更新；无新增迁移。已被旧版本清空的引用不会自动覆盖恢复，旧 pending 请求仍需用户重新附加素材或修复引用后明确审批。
