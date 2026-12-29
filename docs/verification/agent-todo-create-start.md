# Todo 创建并开始修复

2026-10-28。

## 原因与改动

本地两轮执行均在 `update_todo_list` 中尝试省略 taskId、创建 `status=in_progress` 的任务。工具 schema 允许该状态，但业务层要求新任务只能为 pending，因此连续返回 `invalid_tool_arguments`，模型最终改为先创建再开始。第一轮由此额外消耗推理轮次并触发模型调用上限。

允许新任务显式以 in_progress 创建，复用原有 pending→in_progress 转移逻辑，绑定当前 run、attempt 和 startedAt。省略状态仍为 pending；其他初始状态继续拒绝。工具说明同步标明创建规则。原版本校验、依赖、唯一活跃任务、完成证据、归属和同事务回执不变，不扩大生成权限。

## 验证

- `make check` 通过：格式、lint、类型、前端与运行时测试、生产构建、Go test/vet。日志：`.runtime/todo-create-start-check.log`。
- 全新隔离 PostgreSQL、真实 River 与 Pi 子进程、模拟推理上游：`TestAgentTodosIntegration`、`TestRiverRoundTripAndRollback` 在 race 下通过。新增验证创建并开始只增一个版本、活跃元数据和后续产物关联、授权读取、拒绝未完成依赖/多个活跃任务/直接完成/旧版本，以及回执失败时任务和 run 绑定整体回滚。日志：`.runtime/todo-create-start-pg-targeted.log`。
- 全量 `tests/integration/test-auth.py` 未通过：前置迁移测试留下版本 24 存在、版本 23 缺失的状态，后续集成测试迁移检查失败。本次没有修改无关迁移或绕过检查；目标测试改用全新隔离库验证。日志：`.runtime/todo-create-start-pg.log`。
- 没有进行真实供应商付费生成或浏览器生成验收。已有历史失败记录不会改写。

## 本地生效

确认 Agent 和媒体均无活动任务后，保留原进程环境及工作目录，优雅重启 8088 API。新二进制 `.runtime/opengencanvas-todo-create-start`，日志 `.runtime/todo-create-start-api.log`；健康接口返回 ready。没有修改数据库配置、供应商凭据、运行预算或提交生成请求。此次不涉及数据库结构迁移。
