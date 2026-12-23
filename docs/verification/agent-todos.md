# Agent Todo 验收记录

2026-10-25。范围：会话 Todo 持久化、两项工具、执行/状态事件关联。未修改 Agent 页面和 DeepSeek 配置，未实现多 Agent，未发起真实模型调用。

## 自动检查

- `pnpm format` 完成；`make check` 通过：格式、lint、TypeScript、91 项前端测试、3 项 Pi runtime 测试、生产构建、Go test/vet。
- `GIN_MODE=release python3 tests/integration/test-auth.py` 通过。使用隔离真实 PostgreSQL/River 与真实 Node/Pi 进程；所有模型响应来自模拟 transport。
- 新增 `TestAgentTodosIntegration`：完整计划/执行/产物闭环、Todo 与对话各自的 revision、事件/step/task 关联、读取恢复、账户权限/停用、接受幂等、版本冲突、依赖环与未完成依赖、双活跃任务拒绝、非法状态、缺少产物/跨会话及同会话跨任务产物拒绝、重排/no-op、批量校验失败无部分提交、成功回执写失败时 Todo/版本/事件整体回滚。
- 运行终态覆盖 cancelled/failed/uncertain、Worker 恢复及迟到响应；完成的草稿保留，未完成活跃任务正确收敛，不自动重发。显式继续保留 taskId 并增加任务 attempt。
- 原会话、技能、配置、图片、画布、账户和队列回归通过。

## 本地运行环境

- 先确认无活跃 Agent run、无 images/agents 待执行队列任务。
- 创建私有数据库备份 `.runtime/agent-todos-live/before-migration.dump`，权限 0600，不公开或提交该备份。
- 从 Goose 00011 升级至 00012；新建 Todo 表和独立清单版本字段。
- 逐表比较迁移前后与服务启动后的完整行摘要：provider_connections、published_models（含 chat_config）、image_tasks、image_assets、canvases、canvas_nodes、canvas_edges 一致。
- 编译新 Go 后端，优雅停止旧本地 API 后启动新进程，Pi runtime 入口已配置；3030 前端进程不变。
- 只读 HTTP 验收：经 `localhost:3030` 的 system/status 返回 200/ready，login 返回 200；未登录的 Todo/执行事件接口均返回 401。
- 新 Todo 表保持 0 项，待执行供应商作业 0 项；没有创建用于验收的真实 Agent 运行，也没有触发媒体生成。

这不是 DeepSeek 真实供应商能力或创作质量验收。当前 Todo 后端已可供后续页面接入，页面不随本次改动展示清单。
