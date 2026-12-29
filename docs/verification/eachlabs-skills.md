# Eachlabs 技能适配验收

日期：2026-11-11。范围：下载 102 个上游技能，将其中 65 个适配并注册到现有创作技能入口；
未修改生成业务、权限、存储结构、HTTP 契约或前端界面。

## 静态与注册检查

- 上游固定到 `7f1f4ff847078e6eb4dc8de9ee8252302571b953`，102 个原始 `SKILL.md` 的
  SHA-256 与 [来源清单](../third-party/eachlabs-skills.json) 一致。
- 65 个适配包通过 skill-creator `quick_validate.py`。每包的附属参考由现有 archive 机制冻结；
  未引入外部 API、鉴权变量、轮询、SSE 或关闭安全检查的执行指令。
- 改动前后对比确认原有 85 个目录条目逐项保持不变，现有目录共 150 个技能。
- 定向 Go 测试通过：目录解析、陈旧修订拒绝、未知路径拒绝、归档副本、损坏归档、
  `read_skill_file` 冻结附属资料以及新增 Eachlabs 包检查。
- catalog/source JSON 的 Oxfmt 检查及改动 Go 文件的 gofmt 检查通过。
- 固定版本 golangci-lint 2.13.2 检查技能包与显式 `httpapi/__test__`，使用项目原有 baseline 分类：
  1146 条历史行宽问题，新增问题 0；未扩大基线。原始报告位于 `.runtime/eachlabs-go-lint.json`。

## 真实数据库与运行时

在新建、验收后删除的隔离 PostgreSQL 数据库中执行：

```sh
go test ./internal/httpapi/__test__ -run '^TestCreativeSkillsIntegration$' -count=1 -timeout=6m -v
```

通过。测试使用正式导出的认证 HTTP 路由、真实 PostgreSQL、River 入队与 Node/Pi 子进程，
遍历当前 150 个技能，包含全部 65 个新增包，验证：

- 技能目录读取、接受请求、相同请求幂等恢复、陈旧修订拒绝。
- 正文与附属包冻结到加密运行快照，已接受内容不因目录变化而改变。
- 草稿真实保存与读取、继续修改保留旧版本、切换或取消本轮技能。
- 未认证与跨账户访问拒绝、入队失败时会话/任务/技能数据整体回滚。

测试目录扩到 150 项后，原夹具的 99–102 号后续请求与目录循环编号相撞，已将后续请求改为独立 UUID
命名空间。没有修改生产幂等规则。

完整日志：`.runtime/eachlabs-skills-integration.log`。推理供应商返回由 transport 模拟，
无真实供应商请求、出图或计费；本次没有浏览器交互验收，也没有声称真实模型能遵循全部创作建议。
未修改前端代码，未运行前端生产构建或全仓库回归。Go 测试已编译实际 embed 技能与调用包；
没有发布或重启用户当前 API，新目录需重新编译并重启 Go 后生效。

## 当前页面加载与选择复核

2026-11-11 后续：用户在 `http://localhost:3032` 的画布中找不到新增技能。
浏览器实测技能列表只有 85 项，搜索“包装设计”无匹配；该前端代理到 `127.0.0.1:8089`，
对应 Go 进程仍运行于新增技能之前的二进制。

已构建 `.runtime/opengencanvas-eachlabs-skills-local`，确认当前数据库无 running River 作业或 running/queued
Agent 运行后，保留原进程环境、数据库、加密密钥、工作目录与运行时路径，优雅更新 8089 服务。
使用正式 `/api/v1/system/status` 确认 ready；没有执行迁移或改变模型配置。

在用户当前正式画布路由刷新验证：技能列表 150 项；“全部”下搜索“包装设计”显示
`eachlabs-packaging-design-generation`；点击后弹层关闭，创作输入框出现“包装设计”技能标记。
未发送创作要求或触发生成。该问题是当前服务未加载新目录，未改写选择器交互或前端界面。
