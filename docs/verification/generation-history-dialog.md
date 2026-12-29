# 生成记录弹窗验收（2026-11-05）

- 静态：改动的三个 TSX 与测试文件通过 Oxfmt、Oxlint（包含无效禁用注释检查），Web `tsc --noEmit` 通过。单次 Impeccable detector 返回空问题列表。
- 定向组件测试：`pnpm --filter @opengencanvas/web exec vitest run src/pages/canvas/__tests__/image-history.test.tsx`，2 项通过。覆盖项目与媒体筛选、悬停不打开详情、点击打开、关闭归还焦点、只读禁止恢复、下载地址、保存期间禁用操作和失败保留弹窗。保存失败场景使用单元测试控制器替身，不等同于数据库故障注入。
- 正式浏览器：独立 agent-browser 会话访问运行中的 localhost:3030 画布路由及真实 8088 Go 服务。读取真实 31 条历史图片记录；原画布保持只读，没有接管或修改。检查日期分组、当前/全部项目筛选、hover 操作透明度为 1 且仍只有一个弹窗、点击后的左预览右详情、Escape 返回资产按钮焦点及原生下载入口。
- 响应式：1440×900 与 390×844 截图检查。窄屏详情上下布局，页面 scrollWidth 为 390px；详情宽 366px，关闭按钮 32×32px，信息区可滚动，底部操作独立保留。触屏操作使用 hover:none 媒体条件直接显示；没有实体触屏设备测试。
- 正式保存：使用正式 API 创建唯一临时画布，在正式 UI 中从全部项目历史的悬停按钮恢复真实图片。正式 GET 返回一个 image 节点，data 只存 assetId、提示词及生成参数；刷新后授权图片已加载（naturalWidth > 0），无错误提示。现有画布接口没有 DELETE；离开临时画布后按其唯一 ID 和名称核对身份，确认未创建生成任务，再通过数据库事务仅清理本轮夹具及其级联画布记录，保留源任务与素材。此项使用真实 PostgreSQL 和原保存控制器，不是模拟保存响应；未改事务/幂等/租约算法，未追加全量数据库回归。
- 截图位于忽略目录 `.runtime/history-gallery.png`、`history-hover.png`、`history-detail.png`、`history-mobile-gallery.png`、`history-mobile-detail.png`。无供应商调用、计费生成或真实音视频播放验证。本轮未执行生产构建或全仓 `pnpm check`/`make check`。
