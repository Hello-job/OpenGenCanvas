# Agent 展开控件统一

2026-10-30。按用户要求，收起时箭头向右，展开后向下；取消可展开行的矩形/胶囊背景、边框及 hover 底色，仅高亮文字和图标。

`AgentDisclosureTrigger` 组合已有 Beui Button，统一箭头、透明样式、32px 最小点击区域和减少动画支持。读取画布、工具明细、思考过程、图片生成、任务清单、任务行及审批详情统一使用。任务列表外层卡片装饰一并移除，键盘焦点采用文字下划线和高亮而非矩形外框。保持原有展开默认状态、错误反馈和业务操作。

验证：`pnpm format`、`pnpm check`（57 文件、296 前端测试，5 runtime 测试，类型/lint/生产构建）。Impeccable 检查无发现。隔离 PostgreSQL + 模拟上游夹具，经正式登录进入 `/canvas/:id` 的历史聊天：折叠箭头计算旋转 -90deg，展开后 none；读取/生成/普通工具/任务入口背景透明且 border 0，悬停背景仍透明，文字从灰色高亮至 rgb(232,232,232)。工具入口高 32px，任务入口高 40px；Enter 展开与 Tab 焦点正常，焦点 outline none、text-decoration underline。390px 窄屏无横向溢出。截图保留于忽略的 `.runtime/agent-disclosure-20261030/screenshots/`。

没有修改业务接口、保存、生成或鉴权；未调用真实付费供应商。

同日文字精简：读取画布与通用工具标题改为默认灰色、400 字重；移除可见的“本次读取”和节点正文成功后的重复摘要，分类范围保留在 ARIA 标签。`pnpm check` 再次通过。正式画布历史聊天中实测标题 font-weight 400、默认 rgb(170,170,170)，分类和错误仍可见；本次截图位于 `.runtime/agent-read-copy-20261030/desktop.png`。
