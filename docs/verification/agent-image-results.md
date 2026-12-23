# Agent 图片结果验收（2026-10-28）

## 实现

- 生成成功且素材确实存在于当前画布图片节点时，不再在 Agent 结果卡片下重复显示图片。复用画布定位回调选中并聚焦节点，每个编辑器实例中的同一素材只自动定位一次。
- 节点尚未收到结果、已删除或被替换时保留图片预览；不会因轮询重建节点。点击“加入画布”复用当前 SaveController 的编辑资格、串行增量保存和失败恢复；只插入素材引用及提示词，不重新生成或上传图片。
- 独立预览的下载与加入画布操作位于左上角，14px 图标、32px 命中区域、55% 黑色半透明背景。桌面悬停和键盘聚焦显示，触屏直接显示。没有当前画布的独立 `/agent` 页面仅保留下载。

## 自动检查

`pnpm format`、`pnpm check` 通过（格式、Oxlint、tsc、Web 223 项、runtime 测试及生产构建），日志 `.runtime/agent-result-check.log`。新增 Hook 回归覆盖结果实际到达后才聚焦、轮询/重挂载不重复聚焦、删除不重建、重复点击只插入一次、保存失败后显式重试不重复插入、编辑代次变化和只读/独立页面。

在独立真实 PostgreSQL 下通过 `TestAgentMediaIntegration`、`TestPlatformPolicyStorageIntegration`、`TestRiverRoundTripAndRollback`（含 race）：素材归属、租约/版本、批次幂等、事务回滚和 River 同事务写入继续通过。日志 `.runtime/agent-result-targeted-db.log`。

额外尝试全量 `tests/integration/test-auth.py` 未通过：已有迁移升级/回滚测试执行后，数据库版本为 24，但缺少 23 的应用记录，后续 Migrate 拒绝乱序迁移。保留错误记录 `.runtime/agent-result-db.log`，未修改无关迁移或把全量数据库验证标为通过。

## 浏览器

使用 agent-browser 独立会话，正式 TanStack Start 路由和正式组件，没有 mock 保存响应。

- 本地已有画布 `/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5` 的历史生成结果：图片预览数量为 0，实际选中节点 `438bb91e-4cef-4560-9b2b-a57e57ad3bba`，视口定位到该图片。没有编辑原画布内容、发起生成或接管编辑权。截图 `docs/design/screenshots/agent-result-focused.png`。
- 独立 PostgreSQL + Go fixture（模拟上游，前端 3031 / API 18191）中打开未加入画布的历史图片：默认工具栏 opacity 0；鼠标悬停后 opacity 1；背景 alpha 0.55；两个按钮均 32×32px、图标均 14px。Tab 从下载到加入画布，操作保持可见。截图 `docs/design/screenshots/agent-result-hover.png`。
- 键盘 Enter 加入当前空画布后，真实 GET 返回 revision 2、恰好一个图片节点及原素材 ID；聊天结果图片消失，画布选中该节点，界面无错误。截图 `docs/design/screenshots/agent-result-added.png`。

所有新增生成链路验证只使用已有结果或模拟上游；没有调用真实供应商的计费生成接口。实体触屏未验证。

补充：下载链接实际返回 HTTP 200、image/png 和 attachment 文件名；刷新后服务端仍恰好一个节点，画布图片重新正常加载。393px 窄屏页面 scrollWidth=393，减少动画设置开启，截图 `docs/design/screenshots/agent-result-mobile.png`。当前 agent-browser 设备模拟仍报告 hover 能力，因此触屏常显分支仅完成代码检查，未宣称触屏实测通过。

## 下载按钮精简（2026-10-29）

正式 `/agent` 路由读取已有老虎图片会话验收：操作容器与下载链接背景透明，操作容器宽 32px，不再横跨图片；局部底色 24×24px、图标 14×14px、点击区域 32×32px。悬停和键盘聚焦显示操作，下载链接无 title、aria-describedby 或 Tooltip；授权下载实测 HTTP 200、image/jpeg、attachment。390px 窄屏页面宽度为 390px。未修改会话或画布内容，未提交生成请求；实体触屏未实测。

`pnpm format`、`pnpm check` 通过（289 项 Web 测试、runtime 测试、类型检查、lint 和生产构建），日志 `.runtime/agent-image-download-check.log`。Impeccable 静态检查无发现。截图：`docs/design/screenshots/agent-image-download-compact.png`、`docs/design/screenshots/agent-image-download-compact-narrow.png`。
