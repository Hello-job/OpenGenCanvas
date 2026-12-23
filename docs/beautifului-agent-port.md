# Beautiful UI Agent 展示迁入

2026-10-29，按用户确认替换展示层。直接采用 Beautiful UI 官方 registry TSX 的结构、展开方式、单题问题布局、工具 chip、任务列表及后续操作布局，接到已有真实运行数据。本轮没有修改 Go 调度、API 合同、数据库、权限或生成计费流程。

## 实际调用

| 来源 | 当前入口 | 状态来源 |
| --- | --- | --- |
| LoadingState | RunExecution | Run 的实际状态和 startedAt；不以组件挂载时间充当运行耗时 |
| ThinkingState | RunContent | 持久化 reasoningText；运行中与完成后均默认收起，仅由用户点击切换 |
| ApprovalCard + GlideMenu | QuestionCard | 真实问题、选项 ID、自定义文本和服务端回答回执 |
| ToolChips | AgentOperationFeed / CanvasOperationCard | 工具、生成、画布保存的真实回执；详情中保留授权节点定位 |
| TaskRows（List） | SessionTodos | 服务端 Todo、摘要、依赖和产物；保留继续任务入口 |
| StreamingText 的正文/操作布局 | AgentResponse | 原有 Markdown 流、授权节点引用与后续指令填入 |
| RecommendationCard 的内容/操作区 | ConfirmationCard → 媒体 / 画布批准 | 原有审批服务、费用和删除提示、提交锁定和错误恢复 |

源码位于 `apps/web/src/components/ui/beautiful-ui/`。来源 URL / SHA-256 见 `beautifului-agent-source-manifest.json`；许可保存在 `licenses/beautiful-ui-MIT.txt`。Beautiful UI 和 Beui 是独立来源；基础 Button 继续复用项目已有 Beui。

## 必要适配

- 删除 Thinking / Tools / Tasks 的演示定时推进和固定结果，删除 StreamingText 的循环播放与示例来源。状态、耗时、成功、失败均来自实际数据；任务接收不等同于画布保存成功。
- Approval Card 保留单题展示，移除平移轨道，以可滚动正文和固定底栏适配浮层。单选非末题自动进入下一题，补齐自定义答案与 ID 映射；只由最终确认提交，不自动提交末题，不在接口成功前显示已回答。切换问题保留答案，缺少必填答案时回到对应问题；提交期间禁用，失败保留草稿，未知结果继续核对同一 requestId。
- 原有生成审批、未知计费结果、权限不足、画布冲突和错误恢复不变。统一确认卡外观，移除没有合同的置信度和模拟接受状态。
- 保留上游 Markdown / 节点引用实现，并修正完整授权节点 token 的包装符号与重复类型名称；继续保留代码块、危险链接过滤和授权定位能力。后续选项只填入输入器，不自动发起生成；正文下不再显示独立复制按钮。
- 采用项目 14px 字体和图标、中性深色 token。只提取所需动画，不全量导入 foundation 的 body / root / theme reset。减少动画时采用静态状态文本和图标，折叠区域 inert / aria-hidden，所有动作保留键盘入口。
- 源组件按本项目 Oxfmt/Oxlint、cn、别名及目录约定整理，无新增 npm 依赖。

## 检查

功能检查与 Impeccable 检查记录另见 `beautifului-agent-review.md`。测试使用正式登录和画布路由、隔离 PostgreSQL/River 与模拟上游；没有真实供应商付费出图。
