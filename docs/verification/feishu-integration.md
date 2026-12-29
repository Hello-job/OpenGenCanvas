# 飞书连接第一版验收（2026-11-04）

## 已通过

- PostgreSQL：`python3 tests/integration/test-feishu.py`，独立临时数据库，Go race detector 开启。真实 Goose 00047、HTTP 路由、会话、GORM 事务、本地文件存储；固定飞书 API 通过仅测试 transport 模拟。覆盖未配置/CSRF、跨账号及不同登录会话的 state、单次消费、凭据加密、Wiki 解析、快照来源、下载归属、导入重试不重复抓取、同请求换 URL 冲突、回执写入失败原子回滚、刷新、断开与读取竞态、未知刷新不重放，不创建 Agent run。
- Go：受影响的 config/assets/agent/integrations/CLI 包测试；相关包和 HTTP 黑盒测试包 vet；改动文件 gofmt。
- 前端：受影响文件 Oxfmt、Oxlint、tsc；飞书面板 4 项测试通过，既有 Agent 输入框/附件上传 9 项测试通过。生产构建通过（保留现有第三方包的 `use client` 打包提示）。
- 浏览器：正式 `/login`、`/agent`、`/integrations` 路由，独立 API 8097 / Start 3037，正常测试账户登录。验证「＋ → 全部应用 → 飞书」、官方授权 URL 与 PKCE、回调同源 BroadcastChannel 关联通知、重新读取服务端状态、Wiki 导入插入附件、来源跳转、原草稿保留、管理页断开后原附件仍在、390px 管理页无横向溢出；没有新增生产鉴权绕过。授权 code 交换与文档接口由测试 transport 返回模拟数据，浏览器完成通知经过真实 callback 和数据库。

截图（运行产物忽略）：`screenshots/feishu-connect.png`、`screenshots/feishu-imported.png`、`screenshots/feishu-mobile.png`。测试数据库和临时服务器在验收后清理，未迁移或重启主服务。

## 限制与无关问题

未提供真实飞书应用凭据，没有执行真实企业应用发布、审批或真实用户授权/文档读取，不宣称真实飞书端到端通过。管理员仍需按 [启用说明](../feishu-integration.md) 配置应用、权限和回调，再应用迁移并重启 Go。

`pnpm go:lint` 的本次改动无新增告警；全仓库入口仍因另一个改动中的 `internal/httpapi/__test__/canvas_collaboration_integration_test.go` 第 155、183、189 行超过 120 列而失败，未修改无关文件或扩充基线。没有运行全量 `pnpm check` / `make check`。

## 当前开发环境启用修复（同日）

用户实际页面出现“连接状态读取失败”后，确认 3030 前端调用状态接口返回 404：8088 仍运行飞书接入前的旧 Go 二进制。沿用旧进程的运行环境、工作目录、会话和加密密钥，确认无 running River 作业后应用 00047，并平滑更新本地 Go 服务。真实 `/api/v1/system/status` 为 ready；未登录状态接口为 401，已登录浏览器请求为 200。用户现有画布和输入草稿未刷新；点击原弹窗“重新读取”后显示“飞书应用尚未配置，请联系管理员”。

这只修复本地服务版本与数据库迁移未同步的问题。服务端没有 FEISHU_APP_ID/FEISHU_APP_SECRET，仍未进行真实飞书授权。管理员填写环境变量、登记精确回调和完成应用发布后，重启服务启用。

## 两步引导替换（2026-11-05）

新连接改为飞书官方应用注册 + 用户设备授权。用户直接在飞书创建/选择应用，再授权文档读取，不手填 App ID/Secret；旧配置 OAuth 仅保留兼容。

- 独立 PostgreSQL 的 `python3 tests/integration/test-feishu.py` 已通过（race 开启）：包含新两步、无平台 App 凭据启动、注册幂等、登录会话/跨用户隔离、Device Code 和应用 Secret 加密、供应商轮询间隔、pending、取消竞态、过期、完成回执、按用户应用 v3 刷新和真实文件快照保存，并保留旧版连接测试。
- 前端飞书面板 4 项、既有输入框 5 项测试通过，验证两步切换、授权前不能导入、按间隔轮询，以及导入重试和跨账号结果隔离。改动文件 Oxfmt/Oxlint、tsc 和相关 Go vet 通过；生产构建通过。
- 真实 Start 路由与独立模拟上游：从「＋ → 全部应用 → 飞书」进入第一步，打开官方创建地址后进入第二步，授权完成后添加 Wiki 文档，原草稿和引用仍在；断开连接回到第一步。这里应用创建、授权和读取的供应商响应均为测试 transport，未代用户点击真实飞书的创建或授权按钮。
- 真实官方 `app/registration` begin 接口探测返回 200，包含有效 device/user code、5 秒间隔和 3600 秒有效期；未输出或保存代码、未创建真实应用。真实企业应用创建与用户授权仍由用户在飞书页面完成。
- 已沿用原服务的环境、会话和加密密钥，将本地数据库迁移至 00048、Go 服务更新为 `.runtime/opengencanvas-feishu-guided`。3030 的健康状态为 ready；未登录状态接口返回 401，当前用户实际管理页返回 200 并显示“第 1/2 步：创建飞书应用”，无需应用环境变量。原画布未刷新。
- 全局 Go 可读性入口仍仅有无关的团队画布测试 155/183/189 行行宽问题；本次业务模块无新增告警，没有扩充基线或运行全量回归。

运行截图（忽略入库）：`screenshots/feishu-guided-step1.png`、`screenshots/feishu-guided-step2.png`、`screenshots/feishu-guided-mobile.png`。

## 重复点击与 Agent 连接感知修复（2026-11-05）

- 创建应用完成后自动开始授权，复用首次点击打开的飞书窗口；不再要求在 OpenGenCanvas 手动点击第二步。恢复已有授权窗口不再被正在进行的状态轮询吞掉点击。用户仍在飞书确认实际创建和授权。
- 普通聊天新增 `feishu_connection` / `feishu_read_document`，每轮启动同时注入当前账号的最新状态；不要求重新建聊天。专用导演/Studio 执行不增加无关工具。只提供按链接读取 Docx/Wiki，不声称支持消息、搜索、日历或写入。
- `python3 tests/integration/test-feishu.py` 通过：真实独立 PostgreSQL、race 开启、模拟飞书。新增 Agent 场景覆盖同一已存在聊天授权前后状态、实际工具读取和来源、工具回执重放、拒绝用户 ID 注入/跨账号、断开后拒绝新读取、读取途中断开的结果丢弃，以及网络请求期间无任务行锁。
- 面板 5 项测试通过，包括自动进入第二步、单窗口复用和轮询中首次点击即可恢复窗口；工具可发现性测试、相关 Go vet、tsc、改动文件 Oxfmt/Oxlint 通过。全局 Go lint 仍仅因无关的团队画布测试 155/183/189 行行宽失败，未扩充基线。
- 正式 `/integrations` 路由、独立 API 8097 / Start 3037 浏览器验证：只点一次继续，观察同一弹出窗口从创建地址进入 accounts.feishu.cn 授权地址，再由服务端模拟授权完成显示已连接。这里没有代用户创建真实飞书应用或确认权限。截图 `/tmp/opengencanvas-feishu-single-click-connected.png`；临时进程和浏览器已关闭。
- 真实 3030 管理页已确认用户账号显示“已连接”。确认无运行中 River 作业后沿用原环境与加密密钥，将 Go 服务更新为 `.runtime/opengencanvas-feishu-agent`，迁移保持 00048，健康接口为 200；未清除已有授权、未刷新用户画布。未执行真实飞书文档读取或额外付费模型调用。

## 只读文档搜索与云盘扩展（2026-11-05）

- 新增 `search:docs:read`、`space:document:retrieve`、`drive:drive.metadata:readonly` 默认申请范围，对应 Agent 搜索、目录浏览和真实文档链接查询。旧基础 scope 仍作为最低连接要求，不使既有连接失效。状态与生成 TS 契约同步返回实际能力、缺失 scope 和当前应用管理入口。
- 独立 PostgreSQL + 模拟飞书的 `python3 tests/integration/test-feishu.py` 通过（race）：HTTP 两步与旧 OAuth、真实文件导入场景保留；Agent 验证旧授权拒绝发现接口但保持文档读取、同一应用/聊天补充授权、新工具回执幂等、搜索偏移与 200 条上限、元数据部分失败/真实租户 URL/查询字段剔除、根目录本地分页、目录游标、资源无权限、非法分页、跨账号与断开后拒绝访问。
- 前端面板 6 项测试、tsc、改动文件 Oxfmt/Oxlint、相关 Go vet 与 Go 可执行构建通过。全局 Go 可读性仍仅有无关团队画布测试 155/183/189 行行宽问题，未修改基线。没有运行全量 check 或额外付费模型调用。
- 开发服务更新前发现有运行中的 River 作业，等到无运行作业后才沿用原环境和密钥更新为 `.runtime/opengencanvas-feishu-discovery`，数据库保持 00048，不新增迁移。真实 3030 管理页已确认原账号显示「文档读取、知识库读取」「待补充授权」以及「管理权限」「补充授权」，未替用户授予新权限。
- 正式 `/integrations` 路由、独立模拟上游浏览器验证：首次返回基础授权，页面保持「待补充授权」；点击补充授权直接打开用户授权而不重新创建应用，完成后显示「文档读取、知识库读取、文档搜索、云盘浏览」及「已连接」。截图 `/tmp/opengencanvas-feishu-permissions-connected.png`；临时浏览器和服务已关闭。未以该模拟结果声称真实企业权限审批或真实文档检索通过。

## 用户选择能力（2026-11-05）

- 当前四项已实现能力全部可选，支持全选、逐项勾选、保存/撤销和全不选。供应商授权与本地启用分开；有效能力取二者交集，停用后不能用旧 Token 新发请求，目录和搜索结果也不宣称未选中的正文可读。
- Goose 00049 保存 `selected_capabilities` 并冻结每次 `requested_scopes`，旧连接/旧待处理步骤保持原范围。正式 `PUT /integrations/feishu/capabilities` 校验账号会话、CSRF、参数及连接版本，以事务保存并取消旧授权；冲突不重试写入。
- 独立 PostgreSQL + 模拟上游：HTTP 场景和 Agent 场景通过（race）。新增覆盖未知/重复/缺失能力、未登录、跨账号、版本冲突、全不选、停用后不请求/刷新、授权只申请所选范围、目录独立授权及刷新、空授权原子回滚、修改选择取消待处理授权、同一聊天停用工具、在途读取跨选择变更时丢弃正文。
- 前端 9 项面板测试、tsc、改动文件 Oxfmt/Oxlint、相关 Go vet 和可执行构建通过。覆盖保存前不写入、保存后禁用导入、空选择禁止授权、409 保留草稿且不覆盖其他端。全局 Go lint 仍只存在无关团队画布测试 155/183/189 的历史行宽问题；未增加基线或跑全量 check。
- 正式 Start `/integrations` + 独立模拟 API 浏览器验收：只选云盘并保存，重新进入仍保留；全选保存后走两步连接；取消未授予的搜索/云盘并保存后不再提示补充授权；全部取消并保存后授权按钮禁用。验证键盘 Space 和 390×780 布局。发现共享 AuthLayout 对 label 的列布局影响复选框，在该分组内限定横向排列，不改其他表单。截图 `/tmp/opengencanvas-feishu-choice-mobile.png`。
- 无运行中的 River 作业后，沿用本地原环境、会话与密钥应用迁移 00049 并更新 `.runtime/opengencanvas-feishu-capabilities`，健康接口 200。实际 3030 页面已确认「全选」和四项能力，以及原账号两项已启用、两项未授权状态。没有更改该用户选择或替用户确认飞书授权；浏览器写入只发生在独立测试账号。未执行真实飞书业务读取或额外付费模型请求。


## 全平台权限目录与身份选择（2026-11-05）

- 从官方公开 `https://open.feishu.cn/api/tools/scope/list` 生成 1,442 项目录快照（内容版本 `155d325bf14a…`）：用户身份 696 项、应用身份 1,339 项（可重叠），111 项已下线。消息、日历、通讯录等完整展示，分类未知项显示“其他”，不再以四项文档工具限制可选范围。`pnpm feishu:permissions:update` 可更新，服务重新构建后生效。
- 真实独立 PostgreSQL、正式 HTTP 路由、Goose 00050 与 race detector + 模拟飞书：`TestFeishuIntegration` 通过，校验完整目录、未登录、缺失版本、目录/连接冲突、未知/重复/身份不符 scope、用户与应用独立保存。仅消息/日历/通讯录用户 scope 可完成两步授权，实际授予被记录且不虚构文档工具；仅应用 scope 的注册完成且不进入用户 OAuth。保留旧 OAuth、隔离、刷新、在途撤销与文件快照场景。`TestAgentFeishuIntegration` 同轮通过，供应商均为测试 transport。
- 前端飞书面板 12 项测试通过；受影响文件 Oxfmt/Oxlint、tsc、相关 Go vet 及 Go 二进制构建通过。`pnpm go:lint` 仍因无关 `canvas_collaboration_integration_test.go:155/183/189` 三处历史长行失败；未改这些文件、关闭规则或扩大基线。
- 正式 Start `/integrations` + 独立 API 8097 / Start 3037：默认两步连接通过；选择用户消息发送、日历读取、通讯录基本信息和应用机器人发消息，保存并刷新后保留；复制配置显示“已复制”。验证分类、筛选全选、下线禁选、跨页选择、撤销及 390×780 有界滚动，无横向溢出。浏览器写入仅在独立测试账户，未发送任何消息或修改真实飞书资料。截图 `/tmp/opengencanvas-feishu-full-desktop.png`、`/tmp/opengencanvas-feishu-full-mobile.png` 为忽略的运行产物。
- 无 running River 作业时沿用原运行环境、会话及密钥，将本地迁移至 00050，更新 `.runtime/opengencanvas-feishu-all-permissions`，健康接口返回 200。真实 3030 管理页已显示用户/应用身份、696 项用户目录和分类入口；该账号存在等待创建应用的步骤，未点击继续、取消或改变真实权限选择，原画布未刷新。
- 真实企业审批、完整所选 scope 的飞书原生授权与新增业务 API 未执行。本版完成完整权限选择与授权接线；Agent 实际业务工具仍为连接状态、文档读取、搜索和云盘浏览，选择消息/日历等权限不等于这些工具已实现。


## 加号菜单回归修复（2026-11-05）

- 修复 MenuList 直接子 Fragment 将多行合并成整块悬停/焦点背景的问题；只改 Agent 输入框的菜单组合，不修改共享控件或权限默认值。
- “全部应用”改为独立嵌套 Beui Popover；父菜单继续显示引用/上传入口，子层提供飞书与管理应用。输入框测试 6 项通过，新增子层打开、父层保留、Esc 只关闭子层及原草稿保留验证；受影响文件 Oxfmt、Oxlint、前端 tsc 通过。
- 在实际 3030 `/agent` 正式路由观察父子 Popover 同时展开、各行独立高亮，验证点击、Esc 焦点返回和右方向键重新展开。未发送聊天、创建飞书应用或修改真实授权。
