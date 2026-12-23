# Go 格式与可读性检查（2026-11-04）

## 配置和入口

Go 保留标准 gofmt，golangci-lint 精确锁定 v2.13.2（要求 Go 1.26，本仓库为1.26.1）。工具由 `scripts/go-quality.mjs` 按需安装到忽略的 `.runtime/tools/golangci-lint/v2.13.2`，不修改系统全局二进制或应用 go.mod/go.sum。下载失败、版本不匹配且安装失败、工具异常、配置/类型加载错误、无报告或无诊断的失败报告及 JSON 解析失败均返回失败。

`.golangci.yml` 只开启约定的可读性检查：lll 120列（tab按4列）、funlen 100行/60语句（不计注释）、gocognit 阈值25、选定 revive 规则（early-return、indent-error-flow、superfluous-else、unnecessary-stmt、var-declaration），以及要求具体规则和解释的 nolintlint。场景测试仅豁免 funlen/gocognit；不可拆分的 json/gorm/jsonschema 结构体标签仅豁免 lll。生成代码按标准标记识别，不使用整个业务目录豁免。关闭每行诊断去重，避免复杂度与长度问题相互遮蔽。

- `pnpm format` / `format:check`：原 Oxfmt 范围与 Go 格式化/格式检查；只读检查不会改文件。
- `pnpm lint` / `check`：原 Oxlint 范围与 Go 可读性检查；`make check` 再运行 Go test/vet。
- `pnpm go:check`：单独运行 Go 格式与可读性检查。
- `pnpm go:lint:all`：不应用历史基线，全部历史问题都会报告并导致失败。
- `pnpm go:lint:baseline:prune`：先确认没有新增或恶化问题，再移除解决项、减少出现次数、降低指标上限；不能扩大基线。

前端/Node 仍使用原 Oxfmt/Oxlint，没有新增 ESLint、Prettier 或 Biome。Node 校验脚本测试位于根 `tests/scripts`，已纳入格式、lint 和默认测试命令。

## 历史基线

首次扫描发现2673条历史诊断；格式整理后经只缩减操作，当前基线记录2671条。基线按文件、规则、诊断文本和源行指纹、出现次数及指标上限匹配。源行位置变化不产生误报；新文件、新诊断、源行改变、相同问题复制超出次数、函数复杂度/长度/语句数超出记录上限均失败。减少复杂度但仍超阈值允许继续清理，清理后应执行 prune 冻结较低上限。修改历史长行需要满足120列限制。nolintlint 始终检查，不能写进基线绕过。

基线是历史债务清单，不表示旧代码已全部满足新规则；没有为接入检查而大规模改写 Agent、权限、事务、队列或画布保存逻辑。不要重新生成或扩大基线来通过检查，相关规则已写入 AGENTS.md。

## 自动执行

VS Code/Cursor 推荐官方 `golang.go`，保存时 gofmt，并通过已核对的 Go 扩展 v2 linter 接口调用同一脚本、检查当前包，只输出未被基线覆盖的问题。该行为依赖安装扩展和信任工作区；CLI 是权威检查。实际本机已模拟扩展传入的 run/输出参数调用成功，没有声称通过原生编辑器 UI 实测。

`pnpm go:setup` / `make install` 配置本仓库 `core.hooksPath=.githooks`，Go 或检查配置变更的提交会检查暂存快照；不修改原暂存区、工作区，也不依赖 HEAD 差异过滤。原有自定义 hooks 不覆盖，安装命令会明确提示如何接入。当前仓库已安装工具并启用 hook。

GitHub `Go quality` 工作流在 push/PR 的 Go 或检查配置变更时执行保护脚本测试、相同 Go 检查和 Go test/vet；Actions 使用核对后的 v6 commit SHA。远程工作流尚未推送执行，不能称远程 CI 已通过。

## 验证结果

- 完整 `make check` 通过：前后端格式、Oxlint、Go 可读性、tsc、127个Web测试文件的629项测试、Agent/Scene runtime 测试、8项工具保护测试、生产构建、Go全包test/vet。
- 8项保护测试覆盖位置变化、新源行/新文件、重复诊断次数、复杂度和函数指标上限、不可豁免的 nolint、缩减基线、工具错误/无效报告拒绝，以及工作区已修复而暂存内容仍不合规时拒绝提交。
- 使用实际固定版本 linter 在临时独立 Go 模块中制造 lll/funlen/gocognit/revive 四类问题，全部被阻止；修复后的源码通过。该验证没有使用模拟 linter 判断规则是否有效。
- 用临时 Git index 运行实际 pre-commit hook，对完整后端暂存快照的格式与可读性检查通过，并核对原 Git index 字节摘要未变；没有提交或暂存用户代码。
- 通过 Go 扩展真实参数形式调用编辑器入口成功。格式检查跳过忽略的运行目录，避免修改本地研究代码。未操作数据库、浏览器业务或付费供应商。

日志在忽略的 `.runtime/go-quality-*`；包含完整检查、工具安装、保护测试、真实规则探针和格式化记录。

参考：[golangci-lint 配置](https://golangci-lint.run/docs/configuration/file/)、[检查项](https://golangci-lint.run/docs/linters/)、[Go 扩展设置](https://github.com/golang/vscode-go/blob/master/docs/settings.md)。
