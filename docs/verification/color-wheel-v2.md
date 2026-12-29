# 分组调色盘替换验收

日期：2026-11-06。范围为正式分组颜色组件，不替换节点颜色合同、接口、权限或保存实现。

## 变更

- `apps/web/src/components/ui/color-wheel.tsx`：迁入已评审原型的几何、柔光、CSS 动画与圆形命中逻辑；继续使用 Beui Button/Tooltip、受控 value/onChange 与禁用状态。
- `apps/web/src/hooks/use-reduced-motion.ts`：媒体变化实时更新，服务端快照不访问 window，卸载移除监听。
- `apps/web/src/constants/group-palette.ts`：仅外圈起点调整为棕色，颜色集合不变；不引入原型的不同 HEX 值。
- 沿用分组菜单的恢复默认、无背景、连续选色、外部关闭与 Escape 关闭。

## 静态与自动检查

改动文件根 Oxfmt 与 Oxlint 通过。`pnpm --filter @opengencanvas/web typecheck` 通过。

Vitest：`src/components/ui/__tests__/color-wheel.test.tsx` 3 项通过，覆盖匹配按下/松开、拖动取消、受控回读、键盘导航与激活、禁用中断、实时减少动画。既有 `src/pages/canvas/__tests__/group-menu.test.ts` 3 项通过，包含所有既有颜色的历史和序列化恢复。修正 lint 后只重跑受影响组件 3 项，未重复全量回归。

## 正式路由运行验收

使用已有登录 Chrome 页 `http://127.0.0.1:3032/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5`，真实组件和服务端保存，不注入编辑器状态或模拟保存响应。

- 选中原有绿色分组，打开“分组颜色”，确认 224px 新版细彩环与柔光、19 个色块和绿色选中态。
- 实际点击橙色色块，`aria-pressed=true`，保存状态由待保存变为已保存。
- 刷新，分组背景恢复为 `rgba(249, 115, 22, 0.12)`，确认真实服务端恢复橙色。
- 重新打开菜单，键盘 Enter 选择绿色，`aria-pressed=true` 并等待已保存，恢复原用户颜色。
- Escape 关闭菜单，页面未出现脚本错误；控制台 error 查询为空。
- 截图：`docs/design/screenshots/canvas-color-wheel-v2.png`（运行产物按仓库规则忽略）。

## 验证边界

本次没有变更权限或持久化结构，没有新增允许色值，因此未修改 Go/OpenAPI/迁移，也未重跑数据库原子性、幂等或租约回归。正式生产构建、实际系统减少动画切换、实体触屏与跨浏览器未验证；减少动画分支在组件测试中模拟媒体切换。


## 2026-11-06 修正：直接采用已确认原型

本节替代上面的旧色目录保留与 Beui 色块包装结论。现版本直接使用原型单层 button 结构、19 个精确 HEX、相同几何、层序、光环、七层阴影、CSS 过渡和 `focused ?? hovered` 活动态；移除旧色调、额外选中环、色块 Tooltip/包装与其默认交互样式。画布只适配选择回调与 disabled，保留真实业务权限和保存。

### 代码/契约

新目录中的 18 个新 HEX 已同步到 `lib/canvas/groups/policy.ts`、Go `internal/canvas/groups.go`、OpenAPI `CanvasGroupData.color` 以及重新生成的 `schema.d.ts`。全部旧值保持可读/可保存，不迁移重写节点。数据仍为 JSONB，未增加存储字段或 DB 枚举约束，无需 Goose 迁移。默认色与无背景入口不变。

### 已执行检查

- 5 个改动前端文件 Oxfmt/Oxlint 通过，Web tsc 通过。
- 色轮组件 3 项及分组命令 3 项 Vitest 通过；断言使用新色值。
- Go build 通过，固定工具版本的 `pnpm go:lint` 通过，无新增可读性问题。
- 独立 PostgreSQL 数据库运行 `go test ./internal/httpapi/__test__ -run '^TestImageGenerationIntegration$' -count=1 -timeout 120s` 通过（约 6.7s），其中正式路由 group fixture 保存/读取全部新色和旧色，覆盖 requestId 幂等、资源归属、无效成员整体回滚和租约接管保护。模拟上游仅为该复用 fixture 提供图片资源，没有真实付费请求。临时数据库在 finally 清理。日志 `.runtime/color-palette-db-test.log`。
- 本地 API 8089 在无运行中 River 作业时正常退出并载入新二进制，保留原运行环境；无 DB 迁移。

### 浏览器与视觉

正式地址 `http://127.0.0.1:3032/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5`，预览 `http://127.0.0.1:4188/`。使用单独 Chrome 验收页，不导航用户正在使用的图片生成器页面。

- 两侧组件均为 224×224 CSS px。逐项对照 19 个色值及实际 width/height/left/top/translate/scale/transitionDuration/transitionTimingFunction，全部相同。
- 七层有效 boxShadow 相同（Tailwind 额外的透明占位阴影不产生像素）；三个环层的 backgroundImage/maskImage/filter/opacity/inset 全部相同。
- 两张真实组件截图合并在 `docs/design/screenshots/color-wheel-exact/comparison.png` 中，已实际打开并排检查；没有以样式数据替代视觉检查。两侧裁切起点存在半像素位置差，不承诺跨浏览器逐像素恒等。
- 实际鼠标进入珊瑚色，`data-lit=#ff7850`、computed scale=1.38；截图 `project-hover.png`。
- 选择新珊瑚色 `#ff7850`，aria-pressed=true，状态待保存→已保存。随后关闭菜单并撤销，刷新确认分组恢复验收前旧黄色 `rgba(245, 158, 11, 0.12)`，已保存。没有遗留临时颜色或自动改写旧色。
- 项目页面已保留打开的新菜单。控制台 error 查询为空。
- 截图目录包含 `preview-reference.png`、`project-rest.png`、`project-hover.png`、`project-context.png`，均按运行产物规则忽略。

本次未重复 Web 生产构建、实体触屏、SSR 或跨浏览器回归；媒体变更与禁用场景沿用组件测试。
