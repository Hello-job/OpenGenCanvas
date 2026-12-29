# Agent 执行页面验收（2026-10-25）

范围：`/agent` 思考阶段、步骤/工具结果、任务清单、取消/恢复交互；不改 DeepSeek 配置，不调用真实供应商，不涉及多 Agent。

## 静态检查与构建

运行 `pnpm format`、`make check`（格式、Oxlint、TypeScript、Web/Pi 单元测试、生产构建、Go test/vet）。新增检查覆盖工具完成但业务错误、结果未知、停止中与终态区分、只渲染公开文本、任务七种状态/完成计数、GET events/Todo 及 AbortSignal。最终日志：`.runtime/agent-ui/check-final.log`。

## 真实数据库与浏览器

以 `tests/integration/test-auth.py` 的一次性 PostgreSQL 数据库运行 `TestAgentTodosIntegration`，通过 Pi 子进程与模拟 SSE transport 生成记录；fixture transport 不访问网络。打开正式 Start `/agent` 路由，独立 API `127.0.0.1:18191`、Web `127.0.0.1:3031`（`API_INTERNAL_URL` 和 `API_PROXY_TARGET` 均指向 fixture）。没有生产环境鉴权绕过，使用 fixture 用户正常登录。

实测：

- 多步工具执行创建两项任务、开始第一项、保存草稿并完成；页面最终显示 1/2，第二项仍待开始，完成步骤折叠；展开任务可查看状态和准备继续。
- 模拟上游 SSE reasoning_content 触发“思考中”，其文本不出现在页面；未伪造思考内容、百分比或逐 token 输出。
- “准备继续此任务”只填入任务 ID/核对要求并聚焦输入，记录到的执行写请求为零。
- 运行中点停止显示禁用的“停止中”；上游响应尚未确认时收敛为“结果未知”，保留只读核对提示；不会错误地宣称上游已取消。
- 已持久化 cancelled Run 显示“已停止”，对应任务“已取消”、0/2；已保存草稿保留。模型失败显示错误原因及 0/0 重试，未映射成自动重发。
- 拦截 Todo GET 模拟断线：保留旧清单并提示过期，任务继续禁用；解除拦截并重新读取可恢复。点击“重新读取状态”没有新增 POST。
- 刷新 cancelled 会话后仍为“已停止”、0/2；刷新和后续键盘交互的网络记录中无 POST。
- 1280px 桌面、390px 移动端无横向溢出；14px 字体、32/36px 按钮命中区实测。键盘折叠任务后 Tab 跳过隐藏任务到执行过程；关闭内容 inert。减少动画模式下活跃动画数为 0。
- axe-core 4.12.1：桌面及移动端滚动到交互内容后 WCAG 2 A/AA 0 violations、0 incomplete。中间检查发现执行 disclosure 缺 region role，已修正并复测。

截图：`.runtime/agent-ui/desktop.png`、`thinking.png`、`mobile.png`。fixture 完成后正常停止并删除一次性数据库；保留生产 3030/8088 服务。

## 复现

`AGENT_UI_FIXTURE` 仅在测试中启用浏览器服务。可用未存在的停止标记路径启动：

```sh
AGENT_UI_FIXTURE="$PWD/.runtime/agent-ui-stop" GIN_MODE=release python3 tests/integration/test-auth.py
```

另开终端以 `API_INTERNAL_URL=http://127.0.0.1:18191 API_PROXY_TARGET=http://127.0.0.1:18191 pnpm --filter @opengencanvas/web exec vite --host 127.0.0.1 --port 3031` 启动 Web。用户 `todo-user@example.test`，测试专用密码见 `agent_todos_integration_test.go`。结束时创建停止标记，fixture 退出并清理数据库，最长等待 25 分钟。标记已存在时测试直接退出，不会保持浏览器服务。不要把测试用户或模拟配置写入正式数据库。

边界：这是模拟上游 + 真实 PostgreSQL/Pi/浏览器验证；没有 DeepSeek 实际会话、实际计费或图片/视频生成验证。


## 布局整理复测

- `pnpm format` 和 `make check` 通过，日志 `.runtime/agent-ui/layout-check.log`。本次仅调整前端布局与折叠行为，没有修改配置、API 或持久化规则。
- 重新启动独立 PostgreSQL/Pi 模拟 fixture，在应用内浏览器正式 `/agent` 路由执行一轮模拟任务，得到 1/2 进度和已保存草稿。
- 605px 应用面板中历史始终在左侧，工具结果均默认折叠。展开执行过程及单个保存工具，右侧内容独立滚动；实测内容区底边和表单顶边均为 671px，没有覆盖，没有横向溢出。
- 会话内容可键盘聚焦并滚动；输入框保持独立占位。通过 React Best Practices 检查受控折叠、稳定步骤 key、无新增查询串行依赖和组件职责。没有真实 DeepSeek 调用。
- 新效果截图 `.runtime/agent-ui/layout-result.png`；演示环境保留供用户查看，fixture 启动 25 分钟后自动退出。

## 画布浮窗复测（2026-10-26）

正式 `/canvas/a6e00000-0000-4000-8000-000000000001` 路由接入同一隔离 PostgreSQL fixture，复用真实画布与 Agent API。测试文件新增画布路由注册与演示画布；模型 transport 完全模拟，媒体 transport 明确拒绝网络请求，生产配置未修改。

浏览器实测底部独立按钮展开浮窗；拖动标题从 (298,14) 移至 (98,60)，收起再展开保持 (98,60) 和输入草稿。发现 display:none 会让拖拽约束重置位置，已改为 visibility/inert 并复测通过。Home 可回到初始位置，展开焦点落在面板。

显式发送模拟会话完成 11 步执行，Todo 为 1/2，保存草稿成功；工具结果默认折叠，展开保存工具显示任务关联、0/0 重试和保存结果。历史在面板左侧按需展开。790×762 浏览器视口中，内容区底边与表单顶边同为 572px，无横向溢出或输入遮挡。

本次不涉及真实 DeepSeek、图片或视频生成验收。检查日志 `.runtime/agent-ui/panel-check-final.log`；截图 `.runtime/agent-ui/panel-result.png`。

最终 `pnpm format`、`make check` 全部通过。浏览器复测 Shift+方向键移动 32px、方向键移动 8px、Escape 收起并将焦点返回入口；视口缩至 436px 后浮窗宽度自动收至 412px，标题与输入框仍可达。
