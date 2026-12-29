# 短剧子 Agent 委派验收

日期：2026-11-20。合同见 [Agent 创作编排](../agent-orchestration.md#角色与工具)。

2026-12-29 更新。角色设计和分镜可在输入齐全时并行执行。已通过隔离 PostgreSQL、River 与本机正式入口验收，见[并行协作与交接](agent-studio-live.md#并行协作与交接)。以下为 11 月的历史记录。

## 实装范围

- 主 Agent 可委派 `character_design`，生成一组人物小传、关系及外貌服装设定。
- 主 Agent 可委派 `storyboard`，按已保存剧本生成分镜草稿。
- 两种角色使用独立内部会话和各自的结构化提交工具。子 Agent 只能读取本轮明确传入的草稿，不能访问父会话、改写来源、共享文件、画布或媒体。
- 子 Agent 每次只能提交一份不可变草稿。主 Agent 采用成果时在主会话写入新的 artifact。不同文件名相同的草稿仍有不同 ID。
- 当前按依赖顺序串行运行子 Agent，每个主 Run 最多委派 4 次，使用共享根任务预算。角色定妆图片仍由主 Agent 通过现有生成工具和审批流程处理。
- 短剧委派仅对短剧相关 Skill 或用户本轮明确提出的短剧任务开放。其他通用对话不获得这些工具。

## 冲突保护

短剧子 Agent 使用独立会话，没有共享文件系统写入入口。来源 artifact 作为不可变内容副本传入，成果作为新的 artifact 保存，采用操作追加新版本；一次委派内的重复提交只复用相同内容，内容不同则拒绝。

code 子 Agent 沿用独立代码工程及 expectedRevision 检查。针对同一工程版本的写入发生冲突时，调用方需要重新读取后再更新。

## 验收状态

工作区已有正式 HTTP/Agent/Pi/River/PostgreSQL 集成测试源码 `apps/server/internal/httpapi/__test__/agent_creative_delegation_integration_test.go`，覆盖两类角色、来源会话隔离、同名草稿隔离及重复提交拒绝。本轮未执行测试或浏览器验收，不能据测试源码宣称运行链路通过。

本机只读核对显示 Goose 最新已应用迁移为 `00073`，`00074_agent_creative_delegations.sql` 仍待应用。当前 Go API/Worker 运行 `.runtime/reference-image-pricing/opengencanvas` 旧构建。目标环境 API、Worker、Pi runtime 与正式页面尚未针对人物设定和分镜委派启用验收。

尚未开放多个子 Agent 并行运行。未来若引入并行写入，需在服务端加入持久资源声明和版本冲突处理，再验收同资源竞争、部分失败、合并与取消传播。
