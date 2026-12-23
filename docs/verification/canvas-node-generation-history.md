# 节点生成历史验收

日期：2026-12-10。设计与数据约定

## 静态检查

- OpenAPI 客户端类型再生成、Web TypeScript、改动范围 Oxlint 与 Oxfmt、Go 格式及 `git diff --check` 通过。
- Web 重点用例 75 项通过，覆盖图片、视频、音频生成，节点渲染，保存控制器、保存差异和 Agent 媒体展示。

## 构建

- Web 生产构建、Go 命令构建和 Agent runtime TypeScript 构建通过。

## 运行验收

- Chrome 使用正式画布入口，对图片和视频分别在同一节点生成 A、B。从历史轮播切到 A，确认节点恢复素材和原始提示词。撤销回 B、重做到 A，再刷新。节点仍显示 A，最近任务仍为 B，切换、撤销、重做和刷新期间各自只有原来的两次任务提交。视频历史在切换时加载了 A 对应的 MP4。浏览器使用真实 HTTP、隔离 PostgreSQL、真实 River 队列和模拟供应商。
- `TestCanvasNodeHistoryAgentReceipt` 通过正式 HTTP 验证节点记录读取、跨账户拒绝、同画布跨节点结果拒绝、过期任务代次冲突、回执写入失败时的原子回滚和原请求重放。回放迁移补录 SQL 从试验画布的持久保存响应恢复两条确认凭证，和在线写入的凭证逐项一致。
- 隔离 PostgreSQL 的 `TestCanvasCollaborationIntegration` 通过，覆盖团队节点锁、实体版本、撤权、个人租约、保存回滚和协作撤销。
- 带 `CANVAS_HISTORY_AGENT_BROWSER=1` 的 Agent 回归在正式画布侧栏打开原对话。原图已成功写入，随后在同一节点生成并保存另一张图。原缩略图仍正常显示，未出现「画布保存未完成，已有素材保留」。夹具中另一张图的尺寸验收仍按原行为失败。

浏览器脚本见 [canvas-node-history-browser.py](../../tests/integration/canvas-node-history-browser.py)，数据库回归见 [canvas_node_history_integration_test.go](../../apps/server/internal/httpapi/__test__/canvas_node_history_integration_test.go)。生成夹具单独模拟无关的 Agent 媒体列表与操作列表，Agent 浏览器回归使用真实 Agent 路由。音频共享历史入口和保存契约，音频供应商、真实付费供应商及目标环境发布待验收。
