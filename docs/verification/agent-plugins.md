# 统一插件第一阶段验收

日期：2026-11-13。范围：现有飞书接入统一插件管理后端；无页面改动。

## 实际运行

- `python3 tests/integration/test-feishu.py --http-only`：通过。
  真实独立 PostgreSQL、正式 HTTP 路由、真实 River 入队；飞书上游由测试 transport 模拟。
  验证目录/安装、停用、移除与重装版本、未知工具拒绝、账号隔离、管理员权限、409、
  写入失败回滚、会话选择持久化、相同请求重放、不同选择冲突及入队失败整体回滚。
  原 OAuth/引导授权/导入测试同时通过。
- `TestAgentPluginMigration`：通过。实际执行迁移 Up/Down/Up，验证已有连接回填、
  原密文和能力偏好保留、新用户不自动安装、旧会话默认继承。
- `python3 tests/integration/test-feishu.py --agent-only`：通过，启用 race 检查。
  真实加密 Run 快照、工具准入、回执和文档读取链路；飞书 HTTP 模拟。
  验证已完成调用不重发、冻结工具集合、显式关闭、角色隔离、Token 刷新不失效、
  新权限不扩张旧 Run、重新授权/停用再启用不复活旧绑定、在途停用不提交文档内容。
- 最后只对工具定义类型转换的 vet 修复重跑 `TestFeishuToolsRemainAvailableInExistingChats`：通过。

## 静态与构建

- Web 与 Agent runtime TypeScript 类型检查通过；OpenAPI 生成 TS 类型完成。
- 改动 Go 文件使用 gofmt。
- 涉及包（含 `internal/httpapi/__test__`）的 Go vet 通过，Go 服务构建通过。
- 固定版本 golangci-lint 按既有基线过滤后新增问题为 0，未扩大或修改基线。
- 集成脚本 Python 语法检查及改动差异检查通过。

## 未验证范围

没有使用真实飞书账号或真实模型完成端到端任务，没有浏览器验收。
模拟上游测试不能证明供应商实时可用性。未迁移或重启当前业务数据库/服务；部署需先执行 `make migrate`。
未实现远程 MCP、写入/发送工具、媒体生成插件或本机软件桥接。
