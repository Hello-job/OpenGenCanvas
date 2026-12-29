# Agent 提交恢复与 Tab 验收（2026-10-28）

## 发现与修正

1. 画布浮窗原先传入不稳定的 onSessionChange，连带使提交 Hook 的恢复 effect 在父组件重渲染时重跑。未提交事务查询返回 404，成功处理又未清除旧错误。主环境日志中请求 `e9879639-c5c3-4c47-90fb-1b0cbaea9f92` 曾查询 404，而真实 PG 对应运行已 succeeded，符合用户截图的误报。现在父级使用稳定 setter，Hook 通过 ref 读取最新回调；恢复只随挂载/账户重跑，成功接受清除旧提示。
2. 真正未确认的恢复不冒充成功，也不自动重发；保留原请求，以中性“上次提交未确认”/“暂时无法核对上次提交”及显式恢复按钮处理。真正提交错误仍保留错误反馈。恢复 UI 显示冻结的 Skill 与候选，不套用新对话默认值。
3. Beui segment Tab 的 layoutId 投影在 fixed 弹层中发生坐标串用；逐帧观察背景相对 Tab 列表的 x 最低约 -761px，切换不同高度列表使顶部从 224px 跳至 204px。改用既有列表局部坐标轨道，列表区域等高，背景只在 Tab 内滑动，内容不再竖向移动。
4. 主文字/图标 14px，描述和恢复状态 12px；所有操作按钮保留至少 32px 命中区。

## 自动验证

- React DOM / jsdom 回归先在旧实现复现两项失败，再在修复后通过：活跃 POST 期间父回调变化不触发恢复查询；旧未知请求不随重渲染重复查询；丢失响应通过查询恢复而不重发；查询 503 不发 POST；刷新找到回执后清理；快速点击串行且不覆盖较新输入。新增 6 项生命周期回归。
- `pnpm format`、`pnpm check` 通过：Oxlint、tsc、Web 210 项、Agent runtime 3 项测试和生产构建。第三方构建指令警告保持原状。无 API 或数据库结构变更。
- UI 机械扫描输出 `[]`。日志 `.runtime/agent-recovery-{check,lint,types,format}.log`、`agent-recovery-before.log`、`agent-recovery-after.log` 和 `agent-recovery-design-detect.json`。

## 正式路由、真实数据库与网络恢复

前端 3031，Go fixture 18191，真实数据库 `opengencanvas_auth_test_agent_recovery_ui_20261028_1`，正式 `/canvas/a6e00000-0000-4000-8000-000000000001`。供应商 transport 为模拟；浏览器只模拟 POST 前断网/延迟，没有替换保存或接受响应。

- 延迟 POST 2 秒，期间收起、重开浮窗。请求 `8ba22836-36bb-40f5-8f74-f7b7af42c4a6` 只有一次 POST、0 次恢复查询，无旧警告，成功后 pending 缓存清理。真实 PG：succeeded，运行 1 条、River 作业 1 条。
- POST 到达服务器前模拟断网，刷新并打开浮窗：没有橙色误报，显示简短中性恢复状态，不自动 POST。显式“检查并重试”先查询 404，然后提交原请求。请求 `ceb1ab26-9f1d-4af8-b15a-87f18ad2b6c6` 的原始与重试请求体 SHA-256 完全相同（`587f7e216cf43a1690db096763191a74f2fcccd42c292e3af600d30ab6a8d04e`），只发一次实际 POST，完成后提示及缓存清理。PG：succeeded，运行/队列各 1 条。
- 取消视频候选后重复断网刷新，恢复控件仍显示已选 2 项且不使用技能，未重新填入默认 4 项或提示词助手；随后可按冻结原请求恢复。

## 动画、字体与布局

- 普通动画逐帧采样：修复后背景相对列表 y 恒为 4px，x 始终处于列表范围，越界帧为 0；切换列表时顶部恒为 152px。数据 `.runtime/agent-tabs-before.json`、`agent-tabs-after.json`。
- 1280×900 桌面、390×844 窄屏：文档宽度 390px，列表内容 x=25…365、高 256px，无横向溢出；DOM 测量 Tab 字号 14px、图标宽 14px、说明 12px。
- 键盘方向键和 Home 继续切换选择。减少动画偏好在页面加载前启用后验证；库的 useReducedMotion 以挂载时偏好初始化；重新加载后采样背景立即落在目标位置，中间位移帧为 0（`.runtime/agent-tabs-reduced-mount.json`）。
- 没有实体触屏、真实 DeepSeek 或付费出图验证；本次重点为提交生命周期和 UI，供应商行为仍为模拟。8088 正式 Go 服务无需重启，3030 前端使用已更新源码。

截图：桌面、窄屏、真实未确认时的恢复入口。
