# HTTP API 按业务分组（2026-11-04）

## 实现

按用户要求将 `apps/server/internal/httpapi` 的正式路由按 accounts、teams、agent、canvas、media、models、platform、credits、connectors、studio 拆为独立 Go 包。根只保留路由引擎创建、日志/恢复/健康检查和账号/团队基础装配；`cmd/opengencanvas/main.go` 明确组装其他领域。

跨业务实际共用的严格 JSON 请求解析、Cookie/CSRF/账号中间件、范围参数解析、错误映射和素材响应移至 shared；领域服务、权限、队列、数据库和保存逻辑未搬进 HTTP 层。账号 Cookie 设置与 Studio 私有素材响应提取为各自包内私有函数，避免排版后超过既有函数长度上限。

52个 HTTP 测试/夹具文件整体移至 `httpapi/__test__`，形成独立的 `httpapitest` 黑盒包，跨业务测试辅助函数保留在同一测试套件内，不编入生产模块。仅新增公开 Cookie 名称合同的测试常量，不为了搬迁公开业务私有实现。资源、迁移、Node runtime 和 Web 夹具相对路径已随目录修正。

Go 默认 `./...` 忽略下划线目录，因此 Makefile test/check、Go quality lint、Git hook 及 GitHub Go quality 工作流均显式包含 `./internal/httpapi/__test__`，所有正式集成 Python 脚本也更新目标。新增保护测试验证默认 lint 实际包含独立套件。AGENTS、目录 README、架构、技术栈与相关使用文档同步。

## 静态与普通检查

- 搬迁前后35个顶层 HTTP 测试的发现清单完全一致，52个原文件均保留；160处字面量路由/分组注册的多重集合一致。
- `pnpm format` 和完整 `make check` 通过：Go及前端格式/lint、TypeScript、128个Web测试文件的631项测试、Agent/Scene runtime、9项工具保护测试、生产构建，以及包含独立 HTTP 套件的 Go全包test/vet。未提供测试数据库时的数据库用例仍按原条件跳过，不能据此宣称全量数据库回归通过。
- 历史可读性基线只按已存在诊断机械迁移文件路径和符号名，指标上限不提高。因包名前缀变长暴露的长行已修复，并合理提取私有处理函数；prune 后历史条目由2671降至2664，无新增豁免或放宽规则。
- 用临时 Git index 执行实际 pre-commit，在完整新目录与独立测试套件下通过，核对原 Git index 字节摘要未变；没有提交或暂存用户代码。

## 真实数据库验证

所有测试使用自动创建/清理的 `opengencanvas_auth_test_*` 独立 PostgreSQL、真实 Goose 迁移，并启用 `-race`。涉及模型时使用测试供应商模拟，未运行真实付费供应商或浏览器服务夹具。

通过的独立库回归：

- `tests/integration/test-teams.py`：账号登录/安全、团队生命周期、成员/邀请/CAS、个人隔离及团队迁移。
- `tests/integration/test-resource-scopes.py`：资源范围和迁移、图片生成、视频/音频上传、裁剪、音频生成、图片操作和重绘。
- 单独新建数据库运行 `TestModelsIntegration`、`TestStudioIntegration`、`TestDirectorTasksIntegration` 均通过，包含模型私有配置、Studio CAS/素材/生成状态及导演台持久会话。
- 全量运行中的 `TestConnectorIntegration` 通过，包含 OAuth 注册/授权、账号画布切换、MCP工具、图片/批量图片/视频执行、正式保存、冲突及未知计费请求保护；River 事务测试通过。

## 全量数据库回归的限制

`tests/integration/test-auth.py` 原本将整个 HTTP 套件放在同一数据库运行，本轮保留其执行语义，仅修改测试目录。该全量命令未通过，出现跨夹具模型密钥与任务/账本残留，以及迁移/素材夹具错误。不能将本轮数据库验证称为整套通过。

已做搬迁前后的隔离复现：复制未整理的 HTTP 源码到独立临时工作区，保持相同领域代码与迁移，再为每个用例分别新建数据库。

- `TestChatConfigurationMigrationPreservesMedia` 单独运行在搬迁前后均通过；整套运行的 vector 类型错误与套件共享状态有关。
- `TestScriptNodesIntegration` 在搬迁前后均失败，错误相同：夹具直接插入 image_assets 缺少当前 schema 必需的 scope_id。这是现有夹具问题，本轮未通过修改权限、表约束或测试断言掩盖它。
- 全量中失败的模型、Studio、导演台用例在各自独立数据库中通过，说明这些失败受套件残留状态影响。其余全量失败未逐一做搬迁前复现，保留完整日志，不声称全部已排除。

验证日志、整理前源码、测试发现清单、诊断迁移和独立复现结果保存在忽略的 `.runtime/httpapi-structure-20261104/`。临时测试数据库均由 finally 清理；未重启现有业务服务、修改生产数据库或调用真实付费供应商。未推送远程 CI，本轮无 UI 修改，未新增浏览器验收。
