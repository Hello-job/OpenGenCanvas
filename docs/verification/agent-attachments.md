# Agent 附件与引用角标验收（2026-10-28）

## 自动检查

`pnpm format`、`pnpm check` 通过：Oxlint、tsc、Web 214 项测试、Agent runtime 测试与生产构建。日志 `.runtime/agent-attachment-check.log`。

新增 Hook 回归：独立 Agent 和带 EditorContext/PersistenceContext 的画布 Agent 都只调用 Agent 图片上传，返回不含 nodeId 的素材引用，不修改节点、申请画布写入或 flush；失败保留待处理状态并阻止另一项上传；显式重试复用原 requestId、文件和 signal；取消失败项中止 signal 且不插入附件。

## 浏览器与真实服务

独立 agent-browser session 正常登录 `http://localhost:3030`，进入正式 `/canvas/3d2c33a9-070b-4303-ad74-3988d6a9e9f5`。保持画布只读，没有接管用户编辑权。Agent 上传经现有真实 Go 服务保存，授权图片地址可读取，输入框显示消息图片；画布前后均为 40 个节点，revision 1861。按 ID 排序比较 API 聚合结果，节点及边内容完全相同（接口返回数组顺序不固定）。

默认序号为 18×18px 圆形、12px 字号；hover 后序号 opacity 为 0，@ 按钮 opacity 为 1。@ 图标 14×14px、底色 20×20px、点击区域 32×32px。键盘从缩略图 Tab 到删除按钮可达，聚焦时隐藏序号并显示操作。点击 @ 增加同编号标签但不重复增加缩略图；删除清除引用。390×844 视口中页面 scrollWidth 为 390，没有横向溢出。

截图：默认、悬停。此前 `agent-rich-input.md` 验收记录中的“画布 Agent 上传创建节点”为旧行为，已由本次要求替换。

本次没有修改服务端权限、保存事务或数据库结构；没有额外运行 Go 数据库集成测试，没有发送 Agent 消息或触发付费生成，未进行实体触屏验证。

## 输入框外展示补充

移除模型看图能力的常驻提示，缩略图改为输入框上方的独立列表。`pnpm format`、`pnpm check` 再次通过，日志 `.runtime/agent-attachment-layout-check.log`。正式画布路由经真实上传验证：上传前后表单均为 102px；缩略图不在 form 内且位于表单上方，图片正常加载，提示文案不存在。390×844 视口表单仍为 102px，页面宽度为 390px。删除功能正常，未发送或触发生成。截图：框外附件。
