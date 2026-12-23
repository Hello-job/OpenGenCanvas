# open-ai-canvas Agent 源码迁入

用户明确要求直接使用 open-ai-canvas 的 Agent 代码，并授权采用其接口和执行逻辑。本次以本地仓库版本 `39b8116d` 为来源，替换此前参照截图重写的展示组件。没有用重新设计的同名组件冒充原实现。

## 来源与调用位置

| 原文件 / 实现 | OpenGenCanvas 使用位置 |
| --- | --- |
| `canvas-cloud-agent-chat-ui.tsx`：AgentChatMessage、AgentReasoningFeed、AgentOperationFeed、AgentToolCard、AgentPendingToolCard、AgentPlanBar、AgentQuestionBar、节点引用、流式文本与后续选项提取 | `apps/web/src/pages/agent/components/conversation/chat-ui.tsx`，由 RunContent、AgentResponse、SessionTodos、QuestionCard、MediaRequestCard、CanvasOperationCard 实际调用 |
| `ai-message-markdown.tsx`、`ai-message-code-block.tsx` | 同一目录下的原版 Markdown 与代码块组件 |
| `agent-operation-feed.ts`、`agent-tool-presentation.ts`、`agent-tool-retry.ts`、`agent-canvas-actions.ts`、`agent-canvas-undo.ts`、`agent-error-presentation.ts` | `apps/web/src/pages/agent/open-ai-canvas/`，原版事件分组及展示规则 |
| `canvas-cloud-agent.css`、`globals.css` 中对应的完整样式块 | `open-ai-canvas/chat-ui.css`，限定 `.oac-agent` 作用域，不引入参考项目的全局页面样式 |
| `cloud_agent_stream.go` 的文本推理发布、UTF-8 限长、事务事件 | `apps/server/internal/agent/reasoning.go`，接入本仓库 Run 行锁、Step 与事件事务 |

来源 SHA-256 与目标文件见 `agent-source-manifest.json`。MIT 许可证保留在 `docs/licenses/open-ai-canvas-MIT.txt`。参考项目当前源码的思考标题是“模型思考”，与用户较早截图里的“思考过程”不同；本次采用实际源码。

## 必要衔接（不是另一套展示实现）

- 原版 Ant Design 按钮调用通过小适配器接到已安装的 Beui Button；原生按钮、DOM 结构与组件状态流程保留。字体、图标统一 14px，命中区域至少 32px；源样式 token 映射到本仓库 token。
- 原版画布引用类型由当前已授权画布投影，保留原版缩略图链接与定位行为。失效/未知引用不能获得定位动作；补充了现有 Markdown 链接保护，避免替换 URL 中的节点 ID。
- 用户附件沿用正式素材读取组件；没有另建公开素材地址。原版工具摘要接受业务状态投影 `publicSummary`，避免“工具已接收”误报“生成和画布保存完成”。有未解决的失败时仍默认展开，直到业务状态解除。
- 原版提问表单转为既有 `AgentInteractionResponse`，答案未知时继续锁住原 requestId。没有存储合同的通用补充说明、推荐默认方案入口不开放；原有多选和自定义回答保留；修正源码自定义多选把每次输入误作新增选项的问题，并阻止空的“自定义”回答提交。
- 原版确认卡的按钮接到现有媒体批准 / 画布保存服务，提交中与读取失败时禁用；不绕开资源归属、租约、revision 或用户批准。
- 原版待办展示状态映射到服务端 Todo；保留任务详情、产物和继续任务入口。终态/等待用户时停止 loading。
- Markdown 代码块采用来源项目实际安装的 Shiki `3.23.0`（MIT，精确锁定，按需加载）。增加复制成功检查与定时器清理。代码高亮主题映射到本应用深色主题。SSR、危险链接和 HTML 拒绝纳入实际 TSX 测试；Vitest 已覆盖 `.test.tsx`。
- 流式文本保留原组件的按积压追赶逻辑；Hook ref 写入移动到 effect，减少动画时不进行逐字展开。

## 接口、持久化与执行

新增 Goose `00026_agent_reasoning.sql`：`agent_steps.reasoning_text`，默认空字符串，数据库限制 32000 字节。不回填或解密历史私有检查点。

`AgentStep.reasoningText` 与 `reasoning_delta` 来自上游 `reasoning_content` / `reasoning` 的文本；只取第一个 completion，不返回 opaque signature、提供商原始 chunk、密钥或内部 Pi 检查点。文本与对应事件在同一 Run 行锁事务中提交，限长保持 UTF-8 完整；已停止或步骤已结束不接受迟到写入。现有 run/session 权限继续保护读取。OpenAPI 与生成类型同步。

前端按原版分段器把真实 reasoning、工具记录与助手正文按执行顺序呈现；刷新从持久化 Step 恢复，事件用于重新读取一致快照。缺少上游 reasoning 时不合成思考正文。

Pi 工具循环、等待生成完成再继续的执行链、River 事务与画布保存已有衔接继续使用。没有替换为参考项目整份 JSON 画布存储，也没有引入其账户/数据库表；这些是与 OpenGenCanvas 已存在业务约束的必要衔接。

## 验证

- `pnpm format`、`pnpm check`（格式、lint、类型、262 项前端测试、5 项 runtime 测试、生产构建）。
- `go test ./...`、`go vet ./...`，隔离 PostgreSQL 下 HTTP/队列 race 集成测试均通过。
- 正式登录与画布路由，模拟上游 + 真实 PostgreSQL/River：四张图自动流程，真实思考记录、提问回答、待办、归档与画布写回；另验手动批准生成和批准排列。
- 浏览器核对正文节点定位、后续选项填入、刷新后思考恢复、窄屏和减少动画。截图保存在 `docs/verification/screenshots/agent-source-port/`。
- 390px 视口实测面板宽 366px，页面无横向溢出；减少动画已启用。自动可访问性检查未发现违规，有 1 项渐变文本对比度需人工复核。
- 未进行真实供应商付费出图。源文件迁入并不意味着参考项目所有其他 Agent 能力已开放；未接入本仓库工具合同的入口不会伪装可用。

## 本地生效

已对本地开发数据库应用迁移 26，并使用本次构建的 `.runtime/openmera-agent-source` 重启 8088 API。重启前确认无进行中的 Agent 任务；健康检查返回 200，未登录访问 Agent 接口返回 401。3030 前端继续使用原开发服务。隔离浏览器验收服务和临时数据库已清理；未触发真实供应商计费请求。
