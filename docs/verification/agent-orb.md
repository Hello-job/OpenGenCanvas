# Agent Orb 与背景验收（2026-10-28）

## 修改范围

用户指定的 shadercn Orb 25 用于画布 Agent 入口与浮窗新对话空状态。入口命中区保持 40×40px（内部 shader 38px），空状态保持 32×32px。浮窗采用 85% 不透明度的 #202020 与 24px 背景模糊；底部选择器、技能预览与历史弹层统一 #262626。接口、权限、提交及保存逻辑无变更。组件来源、依赖、适配与非商用 shader 许可说明见 `docs/ui-components.md`。

## 静态与构建检查

- `pnpm format`、`pnpm check` 通过：Oxfmt、Oxlint、tsc、38 个 Web 测试文件共 210 项测试、3 项 Agent runtime 测试、前后端 Node 生产构建。
- 日志：`.runtime/agent-orb-format.log`、`.runtime/agent-orb-check.log`。保留已有第三方 `use client` 打包提示。
- Orb 单独动态 chunk 约 325.5 kB / gzip 97 kB，在浏览器挂载后且 WebGPU 可用时加载。SSR 不请求 GPU，不影响已有路由与输入加载。

## 正式路由浏览器检查

使用独立 agent-browser session、启用 WebGPU，经正常登录访问现有 `http://localhost:3030/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5`，连接现有 Go 服务。保持画布只读，未接管编辑权、改动节点、发送消息或触发生成。

- 两个 canvas 首帧 opacity 均为 1，入口命中区测量 40×40px。普通动画下，间隔 400ms 的 PNG 帧不同；小尺寸 shader 根据 280px 基准调整采样距离后保留折叠纹理。
- 浮窗 computed background 为 #202020 / 0.85，backdrop-filter 为 blur(24px)。将浮窗通过原有键盘移动功能移到图片上方，视觉确认背景轻透、文字与输入框清晰。
- 模型、技能、权限弹层 computed background 均为 rgb(38,38,38)。原有菜单、搜索和选中状态正常。
- `prefers-reduced-motion: reduce` 下相隔 350ms 两帧一致；开启减少动画后重新加载，两个 Orb 仍有可见首帧。
- 390×844、DPR 2：documentWidth=390，无横向溢出；浮窗 x=12、width=366、right=378、高 560。Orb CSS 尺寸仍为 38/32，buffer 为 76/64。权限弹层宽 320、left=12，未溢出视口。
- 临时在浏览器模拟 navigator.gpu 不可用，再通过正式路由重新挂载：GPU canvas 为 0，两处静态占位均可见，聊天与编辑框可用。该模拟只用于测试浏览器能力，未加入产品开关。
- 收起后焦点返回入口，Enter 可重新打开面板且焦点进入面板；浏览器没有未处理错误。

未执行实体触屏、真实供应商计费或数据库写入验收，本次仅调整视觉组件。

截图：
- `docs/design/screenshots/agent-orb-desktop.png`
- `docs/design/screenshots/agent-orb-models.png`
- `docs/design/screenshots/agent-orb-skills.png`
- `docs/design/screenshots/agent-orb-mobile.png`
- `docs/design/screenshots/agent-orb-mobile-permissions.png`
- `docs/design/screenshots/agent-orb-fallback.png`
