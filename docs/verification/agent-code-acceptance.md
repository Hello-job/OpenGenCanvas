# 代码成果验收验证

日期：2026-11-17。实现范围见[合同](../agent-code-acceptance.md)。本轮未改画布保存逻辑、未增加 UI 控件，未执行全仓库测试或 Web 生产构建。

## 已通过

- 定向 Go 测试共 14 项：5 项新的业务/解析场景、1 项新的正式 HTTP 链路，以及 8 项原有编排、权限、审阅、显式记忆、共享预算与取消/回滚场景。
- 新链路真实执行 Go API、Pi Node 进程、PostgreSQL、River 和离线 Docker。模型供应商 HTTP 使用测试 transport，不代表真实模型遵循或供应商扣费验证。
- 固定要求为 `result.txt` 严格 25 字节、不带末尾换行。模拟主模型在委派中放宽为允许换行，子模型第一版产出 26 字节；实际检查失败且禁止发布。模拟子模型提前声称完成，completion guard 发出一次持久修正反馈；第二版实际为 25 字节、通过并发布 revision 2，根任务成功。
- 验证读取实际文件、代码/成果/要求变化后旧证据失效、过期审阅拒绝、重复发布及反馈幂等、跨用户拒绝、路径穿越拒绝、压缩后要求保留、修正次数耗尽、未知执行禁止重新派发、旧运行无要求时行为兼容。
- 正式 HTTP 验证重复 requestId 恢复、修改要求返回 409；通过 River 插入失败触发事务回滚，已插入的要求和 Run 不残留。独立测试库已清理。
- Agent runtime 12 项测试通过；Web 展示规则 4 项测试通过。
- Agent runtime 构建、runtime/Web 类型检查、相关 Go 包和 `internal/httpapi/__test__` 的 `go vet` 通过。
- TypeScript 改动文件 Oxfmt/Oxlint 检查通过；OpenAPI 已生成 TypeScript 类型，Go 改动文件执行 gofmt。

## 检查限制

全库增量 Go lint 发现用户已有、此次未修改的 `internal/agent/media.go:73`：`mediaOptions` 79 条语句和认知复杂度 93。未扩大基线、关闭规则或修改该无关模块。本次新增文件和修改位置的行宽问题已修正；最终 lint 仅剩上述两项无关问题。

没有浏览器交互验收：界面只补充真实错误文案，没有新组件或新交互；实际执行入口通过正式 HTTP 路由验收。没有真实供应商付费调用、生产部署或当前开发实例迁移/重启。没有把一般自然语言任务评测或图片/视频质量检查算入本批。

运行产物（忽略目录）：`.runtime/agent-harness-verification.log`、`.runtime/agent-harness-lint.log`、`.runtime/agent-harness/report.json`。
