# Beui 原生滑动背景恢复（2026-10-28）

## 实现

- 删除 `components/ui/beui/local-highlight.tsx` 及其全部调用。菜单恢复 Beui `SharedLayoutBg` 的共享 `layoutId`、AnimatePresence、淡入淡出及弹簧；Combobox 恢复条目内部的共享背景。
- 普通 Tab 恢复 Beui 的共享布局选中背景。官方针对 `icons="selected"` 的宽度跟踪分支保留，只用于这个原有场景，不再扩大到全部 Tab。额外悬停背景作为小补丁放在 Tab 按钮内，复用同一 Motion 机制、实例作用域和过渡，没有另设测量控制器。
- Popover、MorphPopover、Select、Combobox、ContextMenu 的 portal 根使用 Motion 原生 `data-framer-portal-id` 与 `layoutRoot`，将实际挂到 body 的内容与 React 祖先投影树隔离。滚动面板使用 `layoutScroll`。
- 保留技能分类随文字宽度、等宽 Tab 文字居中、仅主动悬停显示技能预览、打开/重开不自动滚动、键盘导航滚动及原有业务回调。

## 原因与对照

普通 `/agent` 路由单次切换在恢复 Beui 后没有复现异常，因此不能将问题简单归因于共享 layoutId 本身。

在只读画布的可拖动 Agent 面板内，加号菜单快速从第二行返回第一行，再立即回第二行，稳定复现异常。只加 `layoutRoot` 仍然失败：背景相对菜单的 x 最低 -3596.64px、y 最低 -978.13px（`.runtime/beui-plus-popover-root.json`）。

检查当前锁定的 `framer-motion@14.6.0` 原始实现 `motion/utils/use-visual-element.mjs#createProjectionNode`：普通元素沿 React 的 VisualElement 祖先寻找投影父节点；`data-framer-portal-id` 会让 portal 从文档投影根开始。React Portal 改变 DOM 位置，不自动改变 React 上下文；画布 Agent 的拖动投影因此被错误继承。给 Popover 根补上此原生标记，保持 Beui 背景源码不变，同一快速折返测试 x 恒为 9px，y 在菜单行范围内（`.runtime/beui-plus-portal-boundary.json`、`beui-plus-final.json`）。

参考：[Beui Shared Layout Background](https://beui.dev/components/motion/shared-layout-bg)、[Beui Tabs](https://beui.dev/components/motion/tabs)、[Beui Combobox](https://beui.dev/components/motion/combobox)、[Motion 布局与滚动容器](https://motion.dev/docs/react-layout-animations)。许可证继续使用仓库现有 MIT 记录，未增加或升级依赖。

## 验收范围

- 真实 `/agent` 和只读 `/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5` 路由，本地现有 Go 服务与数据库。未接管画布编辑权、未提交生成。
- 原生背景的技能跨项悬停、分类悬停/切换、权限菜单、模型 Tab、滚动后的技能与模型列表。分类选中背景最终与目标项坐标一致，额外稳定采样见 `.runtime/beui-native-tab-settled.json`。
- 打开和重开技能：预览不显示，列表 scrollTop=0；悬停出现预览，移出隐藏。End 到末项，Home 回到 0。
- 390×844：文档宽度 390px，无默认预览和页面横向溢出。截图 `docs/design/screenshots/beui-native-skills-mobile.png`。
- 浏览器脚本和几何结果：`.runtime/beui-native-verify.py`、`beui-native-browser.json`、`beui-plus-verify.py`、`beui-plus-final.json`。
- 静态、类型、单元测试和生产构建：`pnpm format`、`pnpm check`，日志 `.runtime/beui-restore-check.log`。没有后端、契约或存储变化。
- 减少动画偏好在导航前启用：模型 Tab 第一采样帧仍为原位置，第二帧起直接落在目标位置，没有中间位移帧。数据 `.runtime/beui-native-reduced.json`。
- 未做实体触屏与真实付费供应商验证。
