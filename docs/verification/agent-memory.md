# Agent 上下文与记忆验收（2026-10-30）

## 实现范围

直接使用 Pi 1.4.0 的压缩接口、Mem0 OSS 3.3.1 和 pgvector 0.8.7。配置入口为 `/admin/agent?tab=memory`；数据库、配置语义与部署说明见 [Agent 记忆](../agent-memory.md)。

Pi 自动压缩保留原始聊天，恢复时保持系统指令、工具定义及工具调用/回执配对。Mem0 按用户、画布及 Embedding 命名空间隔离，在同一画布的不同聊天中召回；提取输入保留用户文字、引用顺序及素材/节点来源。没有画布的聊天暂不写入长期记忆。

## 自动验证

- `pnpm format`、`make check`：格式、Oxlint、TypeScript、Web/运行时测试、生产构建、Go test/vet。
- `TestAgentMemoryIntegration -race`：隔离的真实 PostgreSQL、Goose、原生 Mem0 子进程与 pgvector；验证配置版本冲突/非法值回滚、保存不调用模型、跨聊天召回、跨用户/画布/Embedding 隔离、所有权复核、未知 POST 不重放、操作回执复用、加密压缩持久化与原始消息保留。供应商 HTTP 模拟。
- `TestAgentIntegration -race`：后台匿名/普通用户/管理员权限、CSRF、配置保存与冲突、响应不泄露凭据。
- `TestAgentMediaIntegration -race`：上传、问题、画布保存、批量生成、未知结果、161 节点分页读取及局部重做/修改/重试。实际触发 Pi 摘要流程，供应商 HTTP 模拟。
- `deploy/postgres/Dockerfile` 成功构建；未替换现有数据库主版本或打开其他主版本数据卷。

日志保存在忽略目录 `.runtime/agent-memory/`：`final-check.log`、`database-tests.log`、`agent-integration.log`、`media-integration.log`、`docker-postgres.log`。

## 浏览器与界面

使用现有正式管理员路由和真实后端，检查 1280px 桌面与 390px 窄屏。表单、抽屉滚动和固定操作区无横向溢出；文字 14px，关闭按钮命中区 32px，其余表单和操作按钮至少 40px。检查修改草稿后 Escape 的未保存提示、继续编辑及放弃操作。复用现有 Beui/Radix 控件，无新增交互依赖。

按 impeccable 检查信息层级、重复说明、可访问操作与响应布局；未提交实际模型配置，未点击付费生成。界面截图在本机 agent-browser 截图目录，审计记录 `.runtime/agent-memory/impeccable.json`。

## 本地运行与边界

本地数据库迁移前已创建权限 0600 的备份，安装本机 PostgreSQL 14 对应的 pgvector 0.8.7 扩展并执行 Goose。API 使用新实现运行，健康检查通过。

长期记忆默认关闭，尚未填写真实记忆提取模型及 Embedding 模型。上述验证不代表真实供应商计费、Embedding 可用性或中文风格提取准确性已经通过。Mem0 3.x 为 ADD-only；新旧事实保留，由检索结果的来源、时间和当前指令处理更正，不承诺自动删除旧偏好。目前采用准确向量搜索，未配置 HNSW。
