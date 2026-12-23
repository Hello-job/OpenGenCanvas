# Agent 工具记录精简

2026-10-30。修复读取画布记录的重复文案和多层折叠。

- 原因：`AgentOperationFeed` 将同一 `operationSummary` 同时传给分组 header、工具 chip 和 detail；`ToolChips` 再提供分组与行两层折叠。这个层级来自 UI，非画布数据的层级。
- 工具返回仍为 `result.details` 中的 `canvasId`、`revision`、`viewport`、`selectedNodeIds`、`nodes`、`edges`、分页/总数字段。节点包含位置、尺寸、内容摘要、生成配置和任务/素材状态。无接口或服务端行为变更。
- 工具行直接平铺，摘要只显示一次；无详情则无展开按钮。画布读取摘要使用本次 nodes 数量，部分读取显示返回数/总数，旧记录缺数据不编造数量。只有实际修改明细或节点引用保留一层展开。错误直接可见，节点不存在明确反馈；未知错误不再引导展开空记录。
- 复用现有 Beautiful UI 来源及 Beui Button / AgentDisclosure，无新增依赖。来源与适配见 `docs/ui-components.md`。

验证：新增读取计数/分页/旧记录、失败可见性、单层展开与重复摘要过滤测试。`pnpm format`、`pnpm check`（295 前端测试、5 runtime 测试、类型、lint、生产构建）。Impeccable 静态检查无发现。

浏览器：隔离 PostgreSQL 与现有模拟上游测试夹具，正式登录进入 `/canvas/:id`，选择既有完整流程历史聊天。读取 0 与 3 个节点两条真实工具回执均无按钮；失败原因可见；已保存排列记录用 Enter 展开后两个节点引用仍可操作。桌面 1280px / 窄屏 390px 无横向溢出，工具文字 14px。无新增付费生成。截图：桌面、窄屏。
