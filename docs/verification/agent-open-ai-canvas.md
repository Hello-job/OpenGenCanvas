# open-ai-canvas Agent 执行与展示移植

2026-10-29。本地参考仓库为 `../github/open-ai-canvas/open-ai-canvas`，读取时 HEAD 为 `39b8116d`。用户分享的 ChatGPT 链接在浏览器显示 `Shared chat not found`，未据此推测对话内容；实现依据实际源码。许可为 MIT，保留 [上游许可](../licenses/open-ai-canvas-MIT.txt)。

## 源码与落点

| 参考源码 | 本项目落点与适配 |
| --- | --- |
| `backend/internal/app/cloud_agent_pi_bridge.go` 的 `executeCloudAgentRuntimeTool` / `settleCloudAgentMedia` | `internal/agent/media_completion.go`：原工具等待真实生成及画布保存完成，沿原 Run/Step/Call 恢复；使用现有 River continuation，释放执行 Worker，画布仍由页面 SaveController 保存。 |
| `web/src/lib/canvas/agent-operation-feed.ts` 的 `buildAgentFeedSegments` | `lib/agent/feed.ts`：直接移植连续操作切分和段首稳定 key，适配持久 Step/Interaction/Media/Operation；过滤成功的计划载体。 |
| `canvas-cloud-agent-chat-ui.tsx` 的 `AgentOperationFeed` | `agent-operation-feed.tsx`：一行最新摘要，点击展开；当前未解决错误默认展开。现有 Beui Button/Disclosure/ToolResult 提供交互，不复制 Ant Design 或整套 CSS，不显示执行步数。 |
| `cloud-agent-plan.ts`、`canvas-cloud-agent-panel.tsx` | 待办和当前问题固定在输入上方；问题不重复出现在消息流，历史回答保留；完成计划收起，输入草稿保留。 |
| `cloud-agent-events.ts` 的媒体 trace 归并 | 同一持久 step/request 投影为一条记录，生成中展示既有 Beui ImageGeneration，结果保存后归并为操作；独立页面的真实媒体预览保留。 |

没有引入新的 Agent 框架、第二份可写画布文档或额外生成入口。公开正文继续使用现有真正的 SSE；私有 reasoning 不进入聊天正文。权限、资源归属、冻结模型/参数、生成幂等及普通画布保存回执沿用原业务合同。

v9 只用于新请求。v8 异步请求保留原合同并有独立兼容测试；v4–v7 历史策略不变。没有数据库结构变化，OpenAPI 与生成 TypeScript 已同步注明完成回执。

## 运行证据

使用真实 PostgreSQL、认证 HTTP、Pi 子进程、River、正式画布路由和 SaveController；推理与媒体上游为拦截式模拟供应商，没有主库生成或真实供应商付费调用。

浏览器完成：电商套图技能 + 实际上传 PNG/TXT → 结构化问题 → 主动回答 → 四张图片逐项自动生成、归档、保存 → 排列 → Todo 完成。没有点击媒体批准或画布保存。运行 `36d8789e-ed59-4b1d-aa7f-175cb55ac0cb` 为 succeeded，恢复代次为 5；四个独立任务成功，原四个媒体工具均返回 complete=true，四个准备操作和一个排列操作均 applied。见 数据库回执。

新增真实数据库测试分别覆盖 manual/automatic：生成归档后故意保留未保存绑定，模型调用数仍停在 2；页面保存素材后才继续模型。人工模式等待批准，自动模式从不进入 waiting_approval；同一 canvas-submit 连续重放返回原任务，最终仅一个请求/任务。原 v8 幂等、未知计费结果不重发、回答恢复、队列事务回滚、跨账户访问、租约代次和删除节点保护测试继续运行。

桌面 1280px 和窄屏 390px：未回答问题只出现在固定区域，普通输入隐藏且可停止；回答后输入恢复。连续工具不再逐条铺卡，操作可键盘展开，完成后仅两个操作段，五张画布图片均加载。窄屏面板 366px，无页面横向溢出；自动模式批准按钮为 0，只有一个运行扫光状态。所有业务文字/图标保持 14px，继续使用已有组件的 SSR、触屏、键盘和减少动画处理。

完成后刷新并重新打开 Agent，仍恢复同一对话、已回答问题、两个折叠操作段和五张已加载图片。确认主库没有进行中的 Agent/媒体执行后，切换本地 8088 服务到新二进制，`/healthz` 返回 ok；没有触发主库试生成。前端 3030 使用当前源码，新请求使用 v9，已有 v8 请求继续按冻结合同执行。

截图：

- 桌面问题、窄屏问题
- 窄屏生成、测量
- 桌面完成、完成测量

## 验证命令

- `pnpm contracts`、`pnpm format`、`pnpm check`：245 个前端测试、5 个 runtime 测试、lint、类型和生产构建。
- Go test/vet；`python3 tests/integration/test-auth.py`：临时数据库中的真实 PostgreSQL/River 回归，包含 `-race`。
- 日志与改动前源码快照：`.runtime/agent-reference-20261029/`。浏览器图片是模拟输出；本轮未验证真实供应商付费出图或真实视频生成。
