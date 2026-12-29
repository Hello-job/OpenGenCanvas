# Agent 模型选择验收

## 新对话模型菜单

2026-12-29 · H0。工作台、快速对话和画布的新对话原先需要分别打开模型菜单和闪电按钮。用户要求在同一菜单预览及调整思考强度，模型由本站接入。三个入口共用 [AgentChatModelPicker](../../apps/web/src/pages/agent/components/composer/agent-chat-model-picker.tsx)。选项、品牌、标签、描述、默认值和可调档位均来自现有公开目录。滑杆的「默认」继续使用供应商默认值，重置回到后台配置。切换时仅保留当前草稿中同型号、同修订的临时选择。

- 静态检查通过，覆盖改动文件格式、Oxlint、仓库目录规则和 Web 类型检查。
- `pnpm build:web` 生产构建通过。构建器提示第三方模块的 `use client` 指令、视频工具的重复导入及插件耗时。
- Agent 模块 45 个测试文件、233 项通过。[选择器测试](../../apps/web/src/pages/agent/__tests__/agent-chat-model-picker.test.tsx)覆盖同名型号、键盘调档、修订变更、忙碌和空目录、已绑定模型及斜向移入滑杆。
- 本机 Chrome 在 3030 的 `/workbench?mode=agent`、`/agent`、`/canvas/:id` 读取已有两个模型，核对了可调与不可调的区别。快速对话中悬停另一行未切换模型，拖动其滑杆后选中标记、强度与入口同步。画布验证方向键、Enter、Escape，以及鼠标斜向跨行进入滑杆和纵向切行。桌面两栏实测宽 256px、240px。390×844 时详情位于菜单上方，无横向溢出。工作台复验了深浅主题。
- 范围限于 Web 选择器和草稿。未改模型接入、会话约束、持久化或派发。未发送生成请求，未运行模拟上游、隔离 PostgreSQL、River 或付费供应商，未部署。以下为历史验收。

## 模型候选与技能删除（2026-10-28）

### 修改

- Skill 通过 ×、Backspace / Delete 或“不使用技能”移除，状态同步到本轮草稿。已有会话接受新轮次时允许修改/清空 Skill，历史消息和已接受运行保持原指令快照。× 删除单独关闭历史分组，撤销不会连带清空刚输入的正文。
- 当前 Agent 公开目录只显示 DeepSeek 兼容型号，前端固定显示 DeepSeek，无推理型号切换入口。后台配置与旧 API 的完整推理执行能力保留。
- `imageModels` / `videoModels` 多选候选默认全选可执行项，明确空数组表示禁用该类型。接受时与 run/session 和 River 作业同事务保存，元数据写入原有加密快照；工具比较说明、输入数量、字段及范围选择 modelId，服务端只接受候选内型号。多候选缺少 modelId 明确返回工具错误；不能借已配置节点或旧单模型字段绕过取消选择。
- 继续采用 Beui Tabs / Button / Select，模型行包含审核能力推导的简短描述和 Lucide 家族符号，14px 字号和图标，至少 32px 命中区；灰阶选中背景、浅色选中文字。

### 静态检查与构建

`pnpm contracts`、`pnpm format`、`pnpm check` 通过（Web 204 项、runtime 3 项测试，Oxlint、tsc 和生产构建）；`make check` 通过。最终 UI 对比度调整后重跑 `pnpm check` 通过，Go 业务修订后 `go test ./...`、`go vet ./...` 通过。构建仅保留现有第三方 `use client` / 循环依赖警告。Impeccable 对修改 UI 的机械扫描为 `[]`。

日志：`.runtime/agent-selection-final-check.log`、`agent-selection-final-go-test.log`、`agent-selection-final-go-vet.log`、`agent-selection-design-detect.json`。

### 真实 PostgreSQL / 队列 / Node 运行时

- `opengencanvas_auth_test_model_selection_final_20261028` 的 `TestAgentMediaIntegration` 通过。使用真实 Goose、GORM、HTTP 鉴权、River 事务及 Pi Node 运行时，供应商 HTTP 为模拟 transport。
- 验证多候选保存、空数组 JSONB 往返、旧单选兼容、重复/过期候选拒绝且不留运行、同 requestId 回执及改输入 409、另一个账户不可读取。接受后改模型名称，运行时仍读到旧候选元数据；运行调用模型查询、尝试范围外型号、缺少具体选择、选择合法型号，只有合法调用产生一个待确认提案，未审批前没有新生成任务或供应商 POST。
- 下一轮清空 Skill 及候选，存在旧单选字段也不能绕过空数组；数据库保存空 Skill 与 `[]`，之前运行的 Skill 和候选保持不变；请求外的其他推理配置不会进入当前 Agent 公开目录。
- 既有手动/自动、生成上限、撤销审批、画布保存、并发租约、原子回滚、未知计费 POST 不重发继续通过。
- `opengencanvas_auth_test_model_selection_composer_20261028` 的 `TestAgentComposerIntegration` 回归通过，保留附件上传/归属、参考图顺序/数量、文档解析、视觉快照和模拟图像像素验证。

日志：`.runtime/agent-selection-db-final.log`、`agent-selection-db-composer.log`。

### 浏览器

正式 Start `/agent` 与 `/canvas/a6e00000-0000-4000-8000-000000000001`，前端 3031、Go fixture 18191，真实数据库 `opengencanvas_auth_test_model_selection_ui_20261028_1`。

1. 新对话自动选中全部可执行生成模型；模型列表包含名称、描述、不同家族图形和选中状态。不可执行模型禁用。取消视频全选与取消一项图片后，已选数从 3 变为 1；实际提交仅保存一项图片及 `videoModels:[]`。
2. × 删除 Skill 保留正文，Meta+Z 恢复标签且正文不变；Home / ArrowRight / Backspace 删除后标签没有复原。已有会话重新选择 Skill 后键盘聚焦后用 Enter 移除，不会误发送。
3. 浏览器会话 `756d2837-a4af-472c-817d-09fc285af4a9` 两轮成功接受，PG 验证两轮均为空 Skill、一项图片、视频空数组。Skill 选择器在已有会话可用。
4. 模型 Tab 支持 ArrowRight 与 Home 切换，tabpanel 与选中态对应；DOM 测量字号/图标均为 14px。DeepSeek 为静态信息，不存在推理型号下拉。
5. 画布新对话默认选中 4 项（含画布可用的视频编辑型号）。模拟 Agent 从已选范围请求 Seedream，用户批准后任务成功、素材归档并保存到节点 `99ff8b43-296c-4980-878a-9f95835f57f6`；PG 确认节点 assetId 与 last_task_id，刷新后恢复图像。没有真实供应商网络调用。
6. 1280×900 桌面与 390×844 窄屏检查；窄屏文档宽度 390px、模型面板内容 x=25…365，没有横向溢出。截图等待弹层动画完成后采集；未使用实体触屏或模拟减少动画偏好，相关支持沿用既有 Beui 源码。
7. 会话内容区域 axe：0 violations、1 incomplete，后者为既有生成卡片 div 的 aria-label；范围不含全站。结果 `.runtime/agent-selection-a11y.json`。

截图：桌面、窄屏。

### 本地运行与验证边界

本机 8088 Go API / River 已重新构建并启动，3030 正式前端继续使用新接口；未登录 `/api/v1/agent/models` 返回 401。本次仅扩展原有 JSONB 和执行快照字段，无数据库结构变化及新迁移。验证涵盖真实数据库、队列、文件归档和浏览器；智能选模的真实 DeepSeek 推理及真实供应商付费出图尚未验证，不能据模拟响应宣称真实付费验证通过。
