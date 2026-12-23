# Agent 画布工具

2026-10-29：当前 tools-v9 的完成工具、操作流、保存依赖、持久人工等待、同 Run 恢复与真实 SSE 以 [Agent 运行合同](agent-runtime.md) 为准；下文保留早期接口与接入背景。新流程不会在媒体待批准、生成或画布结果未保存时将整轮标为成功。


2026-10-27，tools-v5。参考 open-ai-canvas 的 `cloud_agent_tools.go`、`cloud_agent_canvas_state.go`、`agent-canvas-sync.ts` 与 `agent-canvas-patch.ts` 的有界读取、实际节点 ID、批量操作和刷新恢复语义。参考代码不作为本仓库权限或持久化规则；仍使用 GORM、Goose、逐节点存储、租约和串行增量保存。

画布发送前先保存当前编辑，冻结 `mediaOptions.context={canvasId,selectedNodeIds}`。所有画布会话均可读取与修改，不再只对电商技能开放；独立创作页清除继承的画布上下文。商品图可以上传，也可直接选中已有图片素材。推理只能读取结构、文字和素材元数据，不能识别图片像素。

- `canvas_get_state`：当前 revision、选区、节点、连线、有效参数与任务状态；默认每页 100 个摘要节点，最多 8 个详情节点；返回 `readMode`（directory/nodes）、`offset`、`nextOffset`、`hasMore` 与截断标识。没有素材 URL 或凭据。
- `canvas_read_text`：按节点读取正文/提示词，每页 8000 字符。
- `canvas_apply_ops`：每批最多 20 项添加节点、修改名称/文字/位置、连接节点。禁止删除、任意 data、素材 URL/ID 和任务状态修改；新 ID 由服务端分配或严格验证。省略坐标的新节点按本批完成后的连线从左向右定位，同级分支上下避让；已有节点及显式指定的坐标保留。相关建点与连线应放在同一批，后续单独连线不自动移动已有节点。
- `canvas_arrange_nodes`：最多 50 个实际节点，省略 `layout` 或使用 `graph` 时，按所选节点间的连线计算上下游层级，从左向右排列，分支和汇合按层分列，独立关系组与无连线节点分开摆放。仅移动指定节点；明确指定 `grid`、`horizontal`、`vertical` 时继续按网格、水平或垂直排列。媒体每个尺寸方向至少预留 480px，避免归档后的比例变化使图片相互覆盖。
- `canvas_get_operation`：本会话的持久状态。只有 `applied` 与 `resultRevision` 是保存回执。
- `generate_media(kind,prompt,parameters?,nodeId?,referenceNodeIds?)`：每次动态创建一个输出，或使用已有空媒体节点。新输出使用本轮已选模型；已有节点沿用其配置。显式引用最多四个拥有已保存图片素材的节点；省略时新节点取选区图片或上传商品图，已有目标沿用已有图片连线。空数组明确不引用。参考图片不等于像素已分析。

每轮数量由冻结的平台 `task.agentMediaRequests` 控制，默认 4，合法范围 1–32；它是费用预算，与节点布局和槽数无关。拒绝的请求也计数。用户选择自动执行后允许本轮画布修改与配额内生成；逐项确认模式需在卡片查看具体修改后批准。图片准备可先保存节点，计费生成仍需批准。

2026-11-11：Agent 的默认建点、关系排列与媒体准备遵循画布左输入、右输出的方向。同一媒体准备批次的输出作为同级分支放在参考节点右侧的一列，整组避让已有内容。布局只生成普通位置修改，不改变内容、连线语义、审批、租约、版本及保存回执合同；无需数据库迁移。前端手动“整理画布”继续使用现有布局实现，服务端关系布局不依赖浏览器执行。

## 保存边界

Worker 只生成不可变提案，不写 `canvas_nodes.data`。Goose 00021 新增 `agent_canvas_operations`，以及普通保存回执的 `content_hash`。提案内容是现有 `CanvasBatch`；页面借助现有 SaveController 先排空本地编辑，再检查 baseRevision，使用操作 ID 作为正式保存 requestId。批次与恢复草稿进入 IndexedDB；在途新增输入留给下一批，旧响应不替换编辑器。

Agent 单独上传的图片可由媒体准备提案创建参考节点。操作读取接口按当前账户补充新节点的只读 `result` 素材元数据，复用画布读取的归属校验；数据库内冻结批次仍只存素材 ID。前端用元数据恢复预览，正式保存前剔除 `result`，保持原始批次与回执 hash。若素材 ID 对应的元数据缺失，应用前报错，不把节点恢复为空节点再自动保存。此修复不自动重写已受旧版本影响的节点或重发媒体请求。

页面确认操作时，Go 在事务内锁运行、提案和画布，核对账户及普通保存回执的完整内容 hash。仅 hash 忽略已更换的页面租约；实际保存仍校验 owner/session/generation/revision。无回执、不同请求体均不能伪造成功。刷新先查回执，不重复插入节点；网络失败保留原批次；409/423 停止写入并保留草稿，不覆盖其他页面。空提示词结构化字段统一省略，避免空数组与省略形式反复触发保存。

自动执行时，模型工具最多等待页面 12 秒，等待期间不持有数据库锁。没有页面或尚未批准时返回 pending，后续依赖修改必须先查实际回执。手动提案不阻塞模型等待审批。失败/停止运行取消未应用提案；已接受生成仍按原有任务合同查询，不能重建被删除节点。

图片准备提案冻结输入素材；保存确认后页面才调用 `canvas-submit`，Go 用当前正式图再次解析并比对模型、提示词、参数、素材、revision 与租约，业务任务、节点 last_task_id、River 作业和审批事件同事务提交。Worker 归档素材后，页面按既有任务身份保护更新结果，并走普通保存。后台模型改动只影响新请求；历史 v4 已接受运行与固定槽合同保留兼容，新运行使用 v5。

## API

- `GET /agent/canvases/{id}/operations` 与 `GET /agent/sessions/{id}/canvas-operations`：归属范围内的操作。
- `POST /agent/canvas-operations/{id}/decision`：`{status:applied|rejected|conflict,errorCode}`，applied 必须有真实普通保存回执。
- `GET /agent/media-models?canvasId=...`：校验画布归属后允许选择需参考图的模型；接收任务时仍检查实际输入能力。
- 原 `/agent/canvases/{id}/media`、`/agent/media/{id}/canvas-submit` 与手动媒体审批继续复用。

部署执行 `make migrate`、`pnpm build` 并重启 Go。迁移没有修改已有节点或模型配置。测试与浏览器证据见 [验收记录](verification/agent-canvas-ecommerce.md)。没有真实供应商付费验证。

2026-10-30：同一轮、同一画布 revision 的连续目录页在消息流中合并成一条读取记录，按节点 ID 去重累计，完成保留 `已读取数 / 总数`。折叠分类也按累计节点计算；模型正文与思考仍各自保留。定向读取、重新从头读取、分页缺口、版本/总数变化、其他工具操作及错误不混入同一累计记录。历史记录通过原检查点工具参数辨认分页，不修改持久事件和原始回执。

2026-10-30 后续：默认读取改为本轮明确引用/选区及一层关联范围，返回 `readMode=focus`；无定位信息回退目录，`scope=all` 显式读取整图。分组与分镜的直接成员随选中范围读取，精确 nodeIds 不额外扩展。局部生成通过 `mediaOptions.followup` 绑定来源，只新增一张，禁止修改原节点；完整边界见 [当前运行合同](agent-runtime.md#精准读取与单张后续操作2026-10-30)。
