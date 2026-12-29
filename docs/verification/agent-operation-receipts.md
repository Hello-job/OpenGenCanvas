# Agent 操作分组与生成回执验收

当前实现见[媒体工具回执](../../apps/server/internal/agent/media_completion.go)、[消息分组](../../apps/web/src/pages/agent/utils/feed.ts)和[操作列表](../../apps/web/src/pages/agent/components/run/run-activity-list.tsx)。

## 工具命名与历史任务验收

2026-12-29 · H0e / H5

- [工具名版本测试](../../apps/server/internal/agent/tool_names_test.go)对比新任务与七种历史版本。每个版本只声明一套工具。恢复时沿用受理时的调用名，已存消息、回执和幂等标识保持原值。部署顺序见[工具命名与历史运行](../agent-runtime.md#工具命名与历史运行)。
- [历史节点链接](../../apps/web/src/pages/agent/__tests__/node-links.test.tsx)和[工具显示](../../apps/web/src/pages/agent/__tests__/tool-names.test.ts)覆盖新旧消息、已删除节点、画布读写和媒体操作分类。
- 静态检查通过，包括 Web 类型检查、改动文件的 lint 与格式检查、接口类型生成和 Git 差异检查。Web 生产构建、Agent runtime、对话原型及 Go 服务构建通过。
- Web 相关 70 个测试文件共 377 项通过。Go 的 Agent 与技能包测试通过。
- 从改名前的 Git 版本读取 5 个工具名，分别比对前端的历史回执展示与后端的版本转换。7 个旧版本均可按原名调用，4 个现行版本保持新名。只按首个下划线分开命名空间和操作，额外前缀、后缀或错误的命名空间都不会触发转换。节点引用仅接受两种已知格式，渲染时重新核对节点访问权。
- `make test-agent-harness` 使用隔离 PostgreSQL、真实 River 队列、Pi 和模拟上游。首次并行测试时品牌形象用例等待阻塞状态超时，单独复跑完整验收通过，未调整超时值。报告保存在本地 `.runtime/agent-harness/core-633b9bcc9d854e138659a4386327931a/summary.json`。
- `TestAgentMediaIntegration` 与 `TestAgentMediaContextIntegration` 分别在独立测试库通过。前者覆盖手动和自动审批、批次生成、结果未知、旧任务续跑和画布保存。后者先将模拟图片模型上架到测试目录，检查独立对话请求中包含两种媒体工具且不开放画布读写。无需临时替换测试代码。
- 浏览器通过本地 `/agent` 加载旧会话，显示 5 条用户消息和 7 段助手回复，未看到工具原名、横向溢出或控制台错误。未调用付费供应商，未部署到目标环境。

## 2026-12-29 对话与回执回归

- [节点引用测试](../../apps/web/src/pages/agent/__tests__/node-links.test.tsx)复现了正文不变时节点被移除后仍可点击的问题。现在引用随可用节点更新。[会话操作测试](../../apps/web/src/pages/agent/__tests__/conversation-actions.test.tsx)覆盖代码块复制和多选问题的自定义输入。
- Web 类型检查、前端改动文件的格式与 lint 检查、48 个测试文件的 251 个用例通过。Web、管理端和 Go 服务构建通过。
- 浏览器从本地 `/agent` 打开已有会话，显示 5 条用户消息和 7 段助手回复，无横向溢出或控制台错误。
- `make test-agent-harness` 在隔离 PostgreSQL、真实 River 队列和模拟上游下通过。报告保存在本地 `.runtime/agent-harness/core-8a7b928f17ac4905a0b5462424b9f57e/summary.json`。未调用付费供应商或部署到目标环境。
- 两个媒体集成用例合跑失败。使用各自的隔离库后，`TestAgentMediaIntegration` 通过。`TestAgentMediaContextIntegration` 还需在读取公开目录前上架模拟模型，仅用临时 Go overlay 补齐此步骤验证通过，仓库内的原用例未改动。

## 2026-10-29 运行证据

当时的 v9 媒体工具等待生成归档和画布保存，沿原 Run、Step 和 Call 恢复。等待期间释放 Worker，页面提交画布变更。v8 异步请求使用原有合同。

使用真实 PostgreSQL、认证 HTTP、Pi 子进程、River、正式画布路由和 SaveController；推理与媒体上游为拦截式模拟供应商，没有主库生成或真实供应商付费调用。

浏览器完成：电商套图技能 + 实际上传 PNG/TXT → 结构化问题 → 主动回答 → 四张图片逐项自动生成、归档、保存 → 排列 → Todo 完成。没有点击媒体批准或画布保存。运行 `36d8789e-ed59-4b1d-aa7f-175cb55ac0cb` 为 succeeded，恢复代次为 5；四个独立任务成功，原四个媒体工具均返回 complete=true，四个准备操作和一个排列操作均 applied。见 数据库回执。

新增真实数据库测试分别覆盖 manual/automatic：生成归档后故意保留未保存绑定，模型调用数仍停在 2；页面保存素材后才继续模型。人工模式等待批准，自动模式从不进入 waiting_approval；同一 canvas-submit 连续重放返回原任务，最终仅一个请求/任务。原 v8 幂等、未知计费结果不重发、回答恢复、队列事务回滚、跨账户访问、租约代次和删除节点保护测试继续运行。

桌面 1280px 和窄屏 390px：未回答问题只出现在固定区域，普通输入隐藏且可停止；回答后输入恢复。连续工具不再逐条铺卡，操作可键盘展开，完成后仅两个操作段，五张画布图片均加载。窄屏面板 366px，无页面横向溢出；自动模式批准按钮为 0，只有一个运行扫光状态。所有业务文字/图标保持 14px，继续使用已有组件的 SSR、触屏、键盘和减少动画处理。

完成后刷新并重新打开 Agent，仍恢复同一对话、已回答问题、两个折叠操作段和五张已加载图片。确认主库没有进行中的 Agent/媒体执行后，切换本地 8088 服务到新二进制，`/healthz` 返回 ok；没有触发主库试生成。前端 3030 使用当前源码，新请求使用 v9，已有 v8 请求继续按冻结合同执行。

截图：

- 桌面问题、窄屏问题
- 窄屏生成、测量
- 桌面完成、完成测量

### 验证命令

- `pnpm contracts`、`pnpm format`、`pnpm check`：245 个前端测试、5 个 runtime 测试、lint、类型和生产构建。
- Go test/vet；`python3 tests/integration/test-auth.py`：临时数据库中的真实 PostgreSQL/River 回归，包含 `-race`。
- 本地数据库回归日志保存在 `.runtime/agent-reference-20261029/all-postgres-final.log`。浏览器展示的是模拟图片。本轮未验证付费出图或真实视频生成。
