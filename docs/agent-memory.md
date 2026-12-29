# Agent 上下文与跨对话记忆

## 上游与职责

- `@earendil-works/pi-coding-agent@1.4.0`（MIT）：直接使用 `findCutPoint`、`generateSummary`，不复制压缩算法。来源：https://github.com/earendil-works/pi/tree/v1.4.0/packages/coding-agent/src/core/compaction 。
- `mem0ai@3.3.1`（Apache-2.0）：OSS `Memory`、Langchain 接口适配、原生 pgvector 存储，提取与检索由上游执行。来源：https://github.com/mem0ai/mem0 ，https://docs.mem0.ai/components/vectordbs/dbs/pgvector 。
- pgvector `0.8.7`（PostgreSQL License），源码提交 `f37c13f68b57d2c3472b2214fbcff699d6d34876`：https://github.com/pgvector/pgvector/tree/v0.8.7 。

Go 维护所有权、配置版本、加密快照、外呼安全与持久化回执。Pi 无供应商凭据、数据库连接和任意 HTTP 权限。独立的 Mem0 子进程只执行预定 search/add 操作，接收服务器生成的数据库配置与隔离范围，不暴露给模型工具。提取和 Embedding 请求仍通过私有 stdio RPC 由 Go 发出，复用 HTTPS/DNS/IP/重定向限制，禁止 POST 自动重放。Mem0 遥测关闭。

## 配置

管理员进入 `/admin/agent?tab=memory`，编辑抽屉设置：

| 字段 | 默认 / 合法值 | 权威来源与消费 |
|---|---|---|
| 跨对话记忆 | 关闭 | `agent_memory_settings.enabled`；只作用于新接受的、绑定画布的请求 |
| 记忆提取模型 | 未选择；必须是启用的 Chat 模型和连接 | 现有 Agent 模型目录；需要 Chat Completions JSON object 输出能力；接受任务时冻结模型参数和加密连接 |
| Embedding 连接 | 未选择；启用的 OpenAI 兼容连接 | 复用现有连接配置、加密密钥、HTTPS 地址与超时；请求 `/embeddings` |
| Embedding 模型 | 未填写；1–256 字符，无空白/控制字符 | 供应商官方型号；不会猜测或用对话模型代替 |
| 输出向量维度 | 1536；1–4096 | 必须填写该型号默认返回的实际维度；不发送可选 `dimensions` 覆盖参数，响应长度必须一致 |

保存使用版本 CAS；409 必须重新载入核对，不自动覆盖。读取失败禁止编辑；抽屉支持取消、离开保护、提交锁定。保存/启用不调用供应商，因此“已保存/已启用”不代表连接或真实模型测试通过。首个用户请求会触发提取/检索费用。

配置由 Goose 00029 持久化。每个接受的 Agent 请求冻结配置及两类连接策略到现有加密执行快照；已有请求不被修改/停用配置重写。Embedding 的连接 ID、根地址、模型、维度共同生成索引命名空间；更换后旧向量保留但不混查。更改提取模型无需重新生成已有向量。

## 会话压缩

在 Pi 的 `transformContext` 中读取 Go 已提交的消息。达到保守输入预算约 70% 时调用上游压缩；保留近期消息，必要时分段处理历史。供应商请求继续使用 Go 的窗口、调用次数和输出限制；压缩也计入模型调用预算，任何不确定 POST 都不会重试。

`agent_compactions` 保存加密摘要与第一条保留消息 ID。只有摘要完整、成功持久化后才替换本次模型输入。压缩不删除或修改 `agent_messages`，不改变聊天展示；恢复时加载本会话有效摘要及后续原始消息。失败请求产生的摘要不会污染后续新请求。截断摘要不能成为检查点，切分位置不能是工具结果，工具调用与回执保持成对。

摘要包含目标、约束及作用范围、参考节点/素材、拒绝方案、未决问题和已发生结果；它是历史数据，不代表新的审批或当前任务状态。恢复后仍须查询真实任务、画布和待办。单条超大消息/不可分工具组合仍可能超过窗口，此时明确报错，不悄悄丢掉内容。

## Mem0 与跨对话

只检索当前用户拥有的当前画布。服务器计算 `hash(userId, canvasId, embeddingNamespace)` 作为 Mem0 `user_id`；模型不能选择或扩大范围。没有画布的独立聊天暂不写入跨对话记忆。

开始执行时检索，正常完成工具链后提取本轮用户明确输入。提取不喂入模型私有推理、工具输出或上传文档正文；来源保留 run/session/canvas、选择节点、按引用顺序排列的素材/节点 ID 及时间。提取指令要求保留具体节点/套图/画布范围，排除待办、审批、执行状态、凭空判断的图像风格和临时试验。每次最多 8 条；检索最多 8 条并限制文本长度。记忆是数据，不能提升权限或替代真实参考图。

**版本语义：Mem0 3.x 的提取是 ADD-only。** 新旧偏好都保留，由上游检索返回关联历史，并将来源时间传给 Agent 处理明确更正；不承诺旧事实自动物理删除。应用不自建冲突消解引擎。当前指令优先；同一目标/属性的明确新更正优先，范围不清应询问。抽取准确性、中文风格指代和长期冲突召回仍需用实际模型评测，模拟接口测试不证明语义质量。

Mem0 的 PostgreSQL 表 `opengencanvas_memories`、`opengencanvas_memories_entities`、`memory_migrations` 由 Goose 按上游结构创建。向量列不固定维度，不同命名空间允许不同维度；使用准确搜索和 scope 索引，尚未配置 HNSW。检索规模增大时可添加维度/命名空间专用索引，无需改抽取算法或搬离 PostgreSQL。

同画布写入流程通过数据库咨询锁串行化。`agent_memory_operations` 保存 search/add 状态与加密结果，`agent_memory_calls` 记录模型外呼、连接和实际返回用量；重复恢复使用已提交结果。未知外呼/部分写入不自动重放；Mem0 返回的新增 ID 会再读取核实，避免上游吞掉写入异常后假报成功。记忆失败明确反馈，已有生成结果、素材与原始聊天不删除。

2026-11-09：执行完成后的 add 失败与业务 Run 完成状态分开。add 回执保留 failed；`run.memoryWrite` 按原回执投影 running/completed/failed/uncertain，无新增持久化状态。业务成功时界面只反馈记忆写入失败或未确认，不把任务标记失败，也不引导重做已完成的任务。记忆写入或失败回执记录不包含原始供应商错误；回执存储不可用时仅记录不含敏感信息的服务端错误。未知记忆外呼和部分写入继续禁止自动重试。检索失败、实际业务失败、画布未保存与计费结果未知的原有规则保持有效。

## 部署与验证

执行 Goose 00029 前，PostgreSQL 必须安装 pgvector 扩展文件。Compose 使用 `deploy/postgres/Dockerfile` 构建 `opengencanvas-postgres:17-pgvector-0.8.7`，保留 PostgreSQL 17/Alpine 和原有卷路径。升级前备份数据库，再构建镜像、运行 migrate、启动服务。不要直接拿 PostgreSQL 17 镜像打开其他主版本数据目录。

本机 PostgreSQL 14 使用相同 tag 源码，以本机 `pg_config` 编译 `make && make install` 后执行迁移。Goose 创建扩展和表；不使用 GORM AutoMigrate。运行依赖通过 pnpm 锁定；Mem0 依赖的 pg/Langchain 按实际接口安装，未使用 SQLite/native AI 功能。

验证包括：Pi 切分/摘要截断和持久化顺序测试；真实 PostgreSQL + 原生 Mem0 子进程的跨会话召回、所有权/画布/Embedding 隔离、配置 CAS、未知结果防重放和原始消息保留；管理员 HTTP 权限/CSRF/无密钥响应；现有生成恢复流程回归。供应商 HTTP 在自动测试中模拟，不声称已验证真实 Embedding 费用、可用性或模型提取质量。
