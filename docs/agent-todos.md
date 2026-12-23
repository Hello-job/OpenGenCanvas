# Agent Todo 持久化与工具合同

2026-10-25。后端已接入，Goose 00012。Agent 页面、DeepSeek 配置和多 Agent 调度不在本次范围；不新增图片/视频执行工具。

## 权威存储与读取

- `agent_todos` 一项一行。会话内持久保存 ID、标题、位置、状态、依赖、Agent 标识、版本、尝试次数、摘要、产物引用、创建/更新/活跃 run、修改来源 step 与时间。
- `agent_sessions.todo_revision` 是整份清单的 CAS 版本，与会话对话 `revision` 独立；每个有实际修改的工具批次递增一次，每个被修改项自身 version 递增一次。语义无变化不递增。
- `GET /api/v1/agent/sessions/{id}/todos` 返回当前会话清单、revision、eventRunId/eventCursor。要求现有登录与归属，响应 no-store；停用用户不能读取。没有浏览器直写 Todo 的接口。
- 清单是跨轮次的当前状态，不是某个历史 run 的快照。事件只追加历史事实，不作为第二套可写清单。`eventRunId/eventCursor` 指向最后一次清单修改的事件；清单为空且从未修改时为 null/0。
- 读取锁定会话行；写入先锁 run 再锁 session。清单、版本、任务事件、工具结果及工具消息在同一事务提交。刷新只读取，不触发执行。

## 工具

`get_todo_list {}` 读取当前清单。`update_todo_list` 提交原子增量批次：

```json
{
  "expectedRevision": 0,
  "reason": "拆分创作和校对步骤",
  "changes": [
    { "title": "撰写分镜草稿", "requiresArtifact": true },
    { "title": "检查镜头连续性" }
  ]
}
```

创建项省略 taskId，服务端分配 UUID，省略 status 时初始状态为 pending，也可显式传 in_progress 在同一事务中创建并开始；其他初始状态仍拒绝。开始时照常检查已有活跃任务、依赖和版本，绑定当前 run 并记录 attempt/startedAt；不得自行编造 ID。更新项使用返回的 taskId，省略字段保持原值。可更新 title、status、position、dependsOn、summary、artifactId；requiresArtifact 只能在创建时确定。

- 更新前读取当前 revision；过期版本返回持久的工具错误 `todo_revision_conflict` 和当前 revision，不覆盖、不盲重试。由于写入口是工具 RPC，这不是一个 HTTP 409 响应。
- 批次最多 32 项，会话最多保留 32 项；完整清单序列化上限 32 KiB。标题最多 100 字符/400 UTF-8 字节，summary 最多 1000 UTF-8 字节，reason 最多 500 UTF-8 字节。
- 位置从 0 连续排列。交换/重排在一个批次中提交所有受影响项；重复位置或空洞拒绝。没有删除操作；取消/跳过保留原 ID、结果与事件历史。
- 依赖只允许当前会话已有任务，禁止重复、自依赖和环。创建批次返回 ID 后可再设置新任务之间的依赖。开始或完成任务时，其依赖必须全部 completed；skipped/cancelled 不算成功。
- 工具错误也有工具结果和结束事件；任何校验失败不改变清单及版本。数据库/事件写入失败整体回滚，不以成功结果兜底。

## 状态、执行与证据

状态：`pending / in_progress / completed / blocked / failed / cancelled / skipped`。

- 同一会话仅一项 in_progress，数据库有唯一约束。明确进入 in_progress 时绑定当前 run，attempt 加一、记录 startedAt；更新清单不会自行调模型或执行任务。
- 活跃任务的 ID 写入 `run.taskId`。之后的模型步骤和业务工具步骤继承到 `step.taskId`，相关执行事件也带该 ID；两个 Todo 控制工具可能处理多项，step.taskId 为 null，逐项 Todo 事件带各自 taskId。
- completed 只能从 in_progress 转入，必须给出公开结果摘要。普通工作项的摘要是 Agent 自报结果，不伪装成独立质量验证。
- requiresArtifact 默认 false，仅在明确规划的里程碑需要草稿时设置；true 的任务完成时必须提供 artifactId。Go 核对草稿已持久化且属于当前会话；允许引用创建 Todo 前或其他 Todo 执行期间保存的草稿。这是引用，不修改草稿与保存步骤的原始归属，也不是独立质量验证。跨会话及不存在的草稿仍拒绝。
- blocked/failed/cancelled/skipped 必须给出摘要理由。completed/skipped 不重新打开；需要新工作时新建任务。failed/cancelled/blocked 可以明确重新进入 in_progress，保持原 taskId 并增加 attempt，不清除过去的失败事件。
- 批次可以同时完成当前任务、启动下一项；服务器先释放旧活跃槽，再占用新槽，全部原子提交。取消/跳过不计入完成数。

## Run 结束与恢复

会话清单可以跨多个对话轮次，不要求一轮内做完。Run 的 succeeded 只代表该轮执行正常结束，不等于整个 Todo 清单完成。

| Run 最终处置 | 仍绑定该 run 的 in_progress 任务 |
| --- | --- |
| succeeded，但未明确提交任务完成 | blocked，原因 agent_run_ended_without_task_completion |
| failed | failed，保留稳定错误码 |
| cancelled | cancelled |
| interrupted / uncertain | blocked，明确中断或结果未知原因 |

服务端清理 activeRunId/run.taskId，递增任务版本及清单版本，并在 run_finished 之前同事务写入 todo_updated。pending 任务、已完成任务和已保存草稿保持原状。恢复读取不会增加尝试次数或重发 POST；继续工作必须通过新运行中的显式任务更新。已有模型 8 次/工具 16 次/180 秒限制保持不变，Todo 操作同样消耗工具预算，不启动后台无限循环或自动重试。

## 事件关联

新增 `todo_created / todo_updated`，沿用 run 内提交有序的 sequence。事件信封含 runId/sessionId/taskId，工具修改还含 stepId；payload 含修改后 Todo、todoRevision、previousTodoStatus 和 reason。自动收敛事件的 stepId 为 null，其原因来自 run 终态；相关失败模型/工具步骤仍通过 taskId 可查。

一次批次可发出多个同 todoRevision 的事件。客户端不能收到第一条就认为整批已应用：将事件作为失效通知，补读 `/sessions/{id}/todos` 的一致快照；保留按 runId/sequence 的补读与去重机制。任务摘要和事件均不包含私有思考或凭据。

## 部署与验收

工具协议修订为 `pi-1.4.0:tools-v3`。新 Go 服务需先应用 Goose 00012，并与编译后的 Node runtime 一起部署；旧冻结修订的排队运行不会静默改用新工具合同。此修订没有更改模型、连接或媒体配置。

真实隔离 PostgreSQL + River/Node/Pi + 模拟上游验证覆盖：完整建计划→开始→保存草稿→凭产物完成→下一项完成；权限与停用账户；幂等恢复；过期版本、依赖环/未完成依赖、非法状态、缺失或跨任务产物；重排与无变化更新；部分修改校验失败的原子回滚；工具成功回执写入失败时任务、版本、任务事件一起回滚；取消、失败、结果未知、中断与显式恢复。没有发起真实模型调用。

本地部署已完成：先生成私有备份，再迁移到 00012、优雅重启 Go API；前端进程保持原状。配置、媒体和画布完整行摘要一致，健康和未登录权限检查正常。`make check` 与隔离数据库全量回归通过。详见 [验收记录](verification/agent-todos.md)。

## 工具诊断与修正（2026-11-12）

- 新建/更新的字段要求由工具 schema 的 `anyOf` 分开约束。新建必须提供标题，只能从 pending/in_progress 开始；更新必须使用 `changes` 项内的真实 taskId。依赖只能引用已创建任务，先取得 ID 再更新依赖，不能使用 T1/TBD/序号。
- 草稿可独立保存，不要求读取、创建或启动 Todo。复杂工作或用户明确要求时才维护清单，可关联本会话已有草稿；pending 仍不能直接完成，归属、状态、版本和事务校验保留。
- 失败回执 `details.issues[]` 提供脱敏字段路径、规则和原因，`details.recoveryHint` 给出修正方式。Pi 的原始异常、输入值不进入诊断；Node 仅传路径/规则，Go 按服务端 schema 白名单生成文本。摘要/原因的 UTF-8 字节限制仍由业务层执行，并给出具体错误。
- 前端根据原调用目标和后续成功清单快照确认恢复；多项更新必须全部满足，未知目标、部分完成、错误回执、不同任务、仅媒体成功均不算恢复。已恢复记录默认折叠，未解决错误保留，详情按需展开。修正后的问答以实际持久化问题卡为依据，读取技能以相同文件为依据；不会推断付费生成已恢复。
- 不改写历史失败步骤，不新增可写状态或数据库迁移。旧回执没有字段诊断时仍使用原错误文案；存在足够调用与结果证据的历史记录也可归并。

## 按需计划与消息归档（2026-11-12）

本节覆盖早期强制草稿证据流程。普通问答、单份草稿/修改、直接媒体生成不因涉及多个工具调用而强制建清单，也不例行读取 Todo；复杂里程碑/依赖/跨轮次工作或用户明确要求计划时才使用。工具仍可用，是否调用由模型按冻结的提示词选择，不能把提示词策略当作权限校验。

`save_creative_draft` 独立写入 agent_artifacts，并与原工具回执同事务提交；失败回滚、会话归属、原始 run/step、请求恢复及真实生成/画布保存状态保持不变。Todo 的 artifactId 可在创建或更新时关联已保存的本会话草稿，不要求重新保存，不会重写原保存步骤的 taskId。requiresArtifact 保留为可选完成条件，兼容已有清单。无表结构变化或数据迁移；OpenAPI 描述及生成类型同步更新。已接受运行的冻结提示词不重写，新运行采用新规则。

前端仅将当前活跃运行创建/更新/接续且未结束的整组清单放在输入区上方。全组 completed/skipped/cancelled，或运行结束/请求停止时，清单回到 createdRunId 对应的消息轮次并默认折叠。blocked/failed/pending 状态不被改成完成；历史清单可展开并通过原输入框准备继续，新运行实际更新该组后才重新进入底部。无关的新运行不拉回旧清单。跨轮次完成也归创建轮次，始终只展示一次；历史显示的是服务端最新清单，不伪造过去的状态快照。
