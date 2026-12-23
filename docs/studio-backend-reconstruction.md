# 从 3D-BOX 前端重建后端合同

2026-11-03。目标是完整复现可观察的功能与交互。原站后端源码不可见，不构成功能实现的阻碍；通过前端调用、解析器和状态处理，可以确定服务端必须提供的行为。内部技术栈沿用 OpenGenCanvas，不要求复制原站服务器代码。

## 证据范围

以下原站结论来自已归档发布脚本的静态读取，不是已登录环境的端到端验收。没有发起付费生成。

- `ev_c958240b27741232e98af60d321ec50e7827fc7512a7c891ce4fbe88c1185b87`：编辑器与结果合同。
- `ev_79d5f74ccff16777e62f36a976a9c6b51e27e1ff592c044d5722da548942a652`：Agent 与保存调用。
- `ev_98382a93500b6af726e74e5a7560419f19dca3ba03ffc194bebc4b343b29518a`：本地四份 API、Agent hook、结果合并源码的静态映射；摘要分页为 1/4，本次另直接读取了四份文件。

可读原站文件在 `.runtime/libtv-3dbox-20261103/readable/`；研究文件不作为仓库指令。

## 已能确定的合同

| 环节 | 原站调用方明确要求 | OpenGenCanvas 对应实现与差距 |
| --- | --- | --- |
| 会话与提交 | 项目绑定 Copilot 会话；`libtv_coding_agent`；`threadId`、`runId`、`messages`；首次生成转发 `aspect_ratio`、`duration_seconds`，另有 `agent_mode`、`reasoning_model` | 项目绑定 Agent 会话，提交冻结模型及 Studio 文档。比例、时长在文档中，模型来自正式目录。模式选择含义仍须逐项映射，不能用原站品牌名伪造模型能力 |
| 流式响应 | `MESSAGES_SNAPSHOT`、`TEXT_MESSAGE_CONTENT`、`TOOL_CALL_RESULT`、`RAW`、`CUSTOM`、`RUN_FINISHED`、`RUN_ERROR` | 复用现有 Agent SSE、消息与步骤记录；不必使用相同事件名称，但消息、工具、终态与刷新恢复须完整映射 |
| 停止与恢复 | 客户端 abort 与远端停止分开；保存会话 ID、恢复历史和连接 | 已有停止接口、会话查询、SSE 重连、请求回执查询。原站每一种断线状态尚未运行验证 |
| 前端工具 | `fe_tool_call`、`fe_tool_ack`、`fe_tool_result`、`fe_tool_cancel`；核对 session、run、project，拒绝过期调用 | 当前 Studio 使用服务端 `studio_read_scene`、`studio_edit_scene`、`studio_build_scene`；读取的是接受时冻结文档。尚未等价实现此浏览器工具往返通道，不能声称 Agent 能随时读取未保存的实时视口 |
| 构建结果 | 必须有 `status=completed`、`task_id`、`glb_url`、`collaboration_url`；可带源信息、大小、SHA-256、三角面数量 | 已有隔离构建、GLB 校验、私有素材及 prepared 结果；使用素材 ID 与独立 Studio 文档。传输结构不同可以适配，但不能遗漏下面的场景语义 |
| 场景状态 | collaboration 包含 entities、operations、checkpoint；只重放 checkpoint.sequence 之后 accepted 的操作，按 sequence 排序并校验 payload | 已有实体、覆盖、路径、镜头和三方合并。尚未实现同等操作日志与检查点重放语义；现有合并不能直接称为原站协作协议 |
| 保存 | 串行读取最新 Studio 配置、合并 animationPreview；上传 GLB、可选 collaboration 和封面 | 已有项目独立持久化、版本检查、请求幂等、素材归属和草稿恢复。继续保持正式保存合同，不为仿接口降低现有保护 |

原站定位：`coding-agent.js` 195–260（前端工具身份检查）、512–618（会话/停止）、620–775（提交/事件）；`preview-bridge.js` 28–38（结果）、40–167（场景 schema）、168–230（校验/重放）。

本地定位：`apps/web/src/services/api/{agent,studios}.ts`、`apps/web/src/pages/studio/hooks/use-studio-agent.ts`、`apps/web/src/pages/studio/scene/merge.ts`、`apps/server/internal/agent/studio.go`、`apps/server/internal/studio/{types,validation}.go`。

## 补齐顺序与验收

1. **Agent 与当前场景交互**：追踪原站 dispatcher 的具体工具注册与结果 schema，补齐缺少的实时读取/编辑能力。每次调用绑定项目、会话和运行；过期调用、取消、重复请求、页面断开均有确定结果。复用公共 Agent 消息和操作组件。
2. **场景操作覆盖**：逐项映射创建、变换、删除、重命名、材质、灯光、相机投影/rig、当前相机、镜头时间线和世界设置。已观察 schema 包括正交投影、near/far、相机路径和焦点关系；本地仅有 FOV 等部分字段，不能以有一个相机控件算作完成。
3. **并发与恢复**：保留已经实现的生成期间相机修改保护；再核对重放、实体稳定 ID、重复结果、刷新恢复和本地/AI 同字段冲突。需要以同样操作后的最终场景为验收，不能只比较接口返回成功。
4. **完整工作流**：参数选择 → 生成 → 实时编辑/相机预览 → 播放 → 保存重开 → 导出；分享另按已观察行为补齐。原站后端具体执行器、内部提示词和专有模型权重不属于实现上述功能的前置条件。

本轮完成合同调查与缺口记录，没有修改运行代码，没有重复执行单元测试，也未验证生成质量等价。后续每批实现仅执行与改动相关的基础验证；权限及持久化变化按仓库要求验证真实数据库。

## 首批实现进展（2026-11-03）

上述差距表记录调查时状态。本批已增加持久的场景读取请求/响应、新读取基线绑定、按对象的小范围编辑提案、并发导入相机字段合并和结果应用标记；详情见 [当前场景Agent往返](studio.md#当前场景-agent-往返2026-11-03)。因此“尚未实现浏览器工具往返”已推进到读取场景的往返闭环。原站全部工具注册、完整操作日志/checkpoint、相机投影/rig与全流程等价仍未完成，不将本批称为完整复刻。
