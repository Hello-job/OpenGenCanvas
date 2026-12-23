# Agent 画布与电商套图验收

2026-10-27。浏览器使用 agent-browser 独立会话，正式 TanStack Start `/canvas/:id` 路由，后端是隔离真实 PostgreSQL、Go、River、Pi 子进程与本地素材存储。推理和图片上游全部由测试 transport 模拟，没有请求真实供应商或产生供应商费用，没有鉴权绕过或模拟画布保存响应。

## 浏览器

1. 登录测试账户，上传商品图，选择电商 Skill、图片模型、自动执行，请求三张：Agent 调用读取、三次生成、重新读取和批量排列。保存后共四个节点、三条素材引用边，三个结果均归档，所有准备与排列操作有 applied/resultRevision 回执。
2. 移除上传参考设置，保留画布商品节点选区，请求两张。服务端第二轮 `referenceImageId` 为空、`context.selectedNodeIds` 为已有商品节点；两个请求均冻结同一个已保存素材 ID，没有重复上传。请求数为三加二，没有四槽残留。
3. 第二组期间刷新，页面恢复媒体任务与结果保存；重新适合屏幕，五个生成结果均在画布并按各批次排列。截图 `.runtime/agent-canvas-tools-restored.png`，原始生成卡片截图 `.runtime/agent-canvas-tools-generated.png`。
4. 逐项确认模式提交文字添加/修改：批准前画布没有新增文字，卡片可展开查看实际修改；批准后有正式保存回执。下一轮自动读取并修改已有文字，`canvas_read_text` 返回已保存正文。媒体数未增加。
5. 浏览器删除一个生成节点后立即刷新：草稿恢复并完成删除保存；重新读取服务端确认节点和对应边都已删除，持续轮询没有重建它。
6. 新标签打开同一画布先只读，显式接管后原页面只读并禁用编辑控件。截图 `.runtime/agent-canvas-tools-readonly.png`。
7. 第二标签提交手动修改提案，在隔离测试库推进服务端 revision 后批准：正式保存返回 409，操作持久状态 `conflict/canvas_revision_changed`，界面保留当前草稿并停止写入，没有覆盖新版本。截图 `.runtime/agent-canvas-tools-conflict.png`。

浏览器还发现并修复空 `promptParts` 数组与服务端省略字段的差异导致反复保存的问题，已加入持久化回归测试。实际图片像素是模拟输出，不能据此判断电商图片质量、一致性或合规性。

## 自动验证

- `make check`：格式、Oxlint、TypeScript、Vitest、前后端生产构建、Go test/vet 通过。最终前端 178 项测试、运行时 3 项测试通过（以日志为准）。日志 `.runtime/agent-canvas-tools-final-check.log`。
- `python tests/integration/test-auth.py`：独立新建临时 PostgreSQL，完整 HTTP/权限/持久化及队列测试在 race 检查下通过，最终删除测试数据库。日志 `.runtime/agent-canvas-tools-full-pg.log`。
- `TestAgentMediaIntegration` 新增三张动态生成准备、实际图片引用、实际网格间距、普通批次保存及确认、跨账户拒绝、无回执不能成功、篡改请求体不能确认、相同 ID 的不同请求体不能保存。原节点删除、租约、版本、任务事务原子回滚、生成幂等与归档测试继续通过。
- 前端 SaveController 验证 Agent 批次使用固定操作 ID、在途用户输入进入下一批、旧响应不覆盖编辑器、已提交回执不重复插入、旧 revision 先保存本地编辑再拒绝提案；原丢失响应与刷新恢复测试继续通过。

## 本地运行

Goose 00021 已应用到本地开发数据库；确认无活动 Agent/媒体任务后更新了 8088 Go 服务，工作目录仍为 `apps/server`，保留原素材路径。3030 正式开发路由和 8088 readiness 均返回 ready。此次更新没有自动生成或修改任何供应商配置。部署其他环境仍须迁移、构建并重启。
