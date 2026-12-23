# 画布连接 Agent 弹窗（2026-11-03）

## 功能范围

画布右上角增加插头入口，打开「在 Agent 中打开」弹窗。左侧选择 ChatGPT、Claude、WorkBuddy 或更多 Agent，右侧显示品牌预览和当前画布，底部复制提示词、打开客户端或保存并返回工作台。按用户要求将原 Codex/ChatGPT 两项合并为默认的 ChatGPT，桌面和网页版在同一项提供。14px 文字/操作图标、灰阶控件；按用户后续明确要求在主面板补充使用步骤，详细接入命令仍放按需帮助中。

地址从原 `/api/v1/connectors` 读取，复用现有会话和契约；关闭时不发起额外查询。校验 HTTPS/loopback、固定 MCP 路径、无 userinfo/query/hash。提示词只带公开服务地址与当前画布 ID/名称/地址，名称按 JSON 数据编码，不加入节点内容、令牌、供应商配置或网页会话历史。

ChatGPT/Claude 桌面链接只预填输入框；ChatGPT 网页版/WorkBuddy 打开官网并尝试复制提示词，更多 Agent 复制通用配置。ChatGPT 桌面沿用官方兼容的 codex:// 协议，不将协议名作为单独的客户端选项。不会自动发送、生成、授予权限或宣称连接成功。保存并离开委托原 CanvasSaveController.flush，确认无 dirty 数据再导航，沿用原离开保护和租约释放。未修改生产 Go 权限、队列、计费或画布保存实现，没有新增迁移。

## 独立测试与检查

- 新增 9 项测试并通过：精确画布和服务端 origin、原样保留 OAuth resource、预填编码、只读交接意图、命令参数安全引用、凭据 URL 拒绝、按需读取、真实错误和剪贴板失败、保存期间禁止重复操作及失败保留弹窗。
- `go test ./...`、`go vet ./...` 通过。Go 改动仅扩展 opt-in 浏览器测试夹具，默认测试运行不会启动它。
- 最终完整 `pnpm check` 通过（117 个 Web 文件、576 项测试、运行时测试及生产构建），日志 `.runtime/agent-connect-dialog-check-final.log`。过程中共享仓库的 Studio 聊天 JSX 编辑和导演台测试类型错误已不再阻塞最终检查；本次未修改那些文件。
- `pnpm format` 已运行，OpenAPI 和生成契约无需更改。

## 真实浏览器与数据库

使用正式 Start 路由 3037、独立 Go 测试 API 8097 和临时真实 PostgreSQL（全部 Goose 迁移）。已登录测试账户，由正式画布业务服务创建画布，页面经正式 API 取得正常编辑租约，无授权绕过。测试不使用生产用户画布。

- 真正打开画布右上角入口，读取真实 MCP 地址，复制当前画布提示词和客户端接入命令成功；仅打开和复制时，Agent Run/媒体任务保持为 0。
- Codex、Claude 两种预填链接的实际 href 包含正确画布 ID；WorkBuddy 官方标识加载成功，网站入口使用真实 HTTPS 地址。未实际唤起系统安装的外部客户端，未宣称其 OAuth 连接已验证。
- Escape 关闭后焦点回到「连接 Agent」按钮；从入口 Enter 打开，Shift+Tab 仍在对话框内。复用 Radix 焦点和关闭合同。
- 390×844、320×640 无页面或弹窗横向溢出；测得弹窗按钮、链接和标题均为14px。窄屏通过鼠标/浏览器模拟验收，未用实体触屏设备。
- 弹窗作用域 axe WCAG2A/2AA：桌面和窄屏均0 violation、0 incomplete。帮助打开时0 violation、2 incomplete（浮层背景隐藏/对比度需人工核对），已实测嵌套关闭和焦点。
- 整页扫描另命中原 React Flow attribution 的10px、4.3:1对比度问题及被弹窗遮挡的背景检查项；未修改无关的第三方 attribution。
- 在正式画布名称输入框编辑后，点击「保存并返回工作台」，真实数据库名称更新、revision=1，canvas_edit_leases 已释放。Agent Run/媒体任务仍为0，节点数未因入口操作改变。

截图和日志位于忽略的 `.runtime/agent-connect-dialog-*`。浏览器、测试 API、Start 进程和独立测试数据库已清理；原3030/8088业务服务继续运行。

## 限制

这次验证的是入口、交接数据、正式保存离开和无计费副作用；没有通过按钮实际发起外部客户端会话或真实付费生成。自定义协议是否能打开客户端取决于本机安装及浏览器许可，保留复制提示词作为手动接入方式。

## ChatGPT 入口合并

按用户要求移除独立的 Codex 选项，默认及显示名称统一为 ChatGPT；同一项提供「在 ChatGPT 打开」桌面预填链接及「打开网页版」。桌面协议仍使用官方保留的 codex://，接入信息为实际 MCP 地址，未修改已有授权或 CLI 配置。热更新时旧选项状态回落到 ChatGPT，避免删除选项造成页面异常。

相关9项测试通过，覆盖默认 ChatGPT、没有单独 Codex 按钮、桌面预填保留精确画布及网页版入口；生产构建通过。`pnpm format`、全仓格式/lint/类型检查通过。此次完整 `pnpm check` 在另一个导演台测试文件 `src/pages/canvas/director/__tests__/scene-prompt.test.tsx` 的4项测试失败，错误为 ResizeObserver 测试替身缺少 unobserve；本次没有修改该模块，不能将这次完整检查称为通过。日志为 `.runtime/agent-connect-chatgpt-check-final.log`，定向测试和生产构建单列于 `agent-connect-chatgpt-targeted.log` 和 `agent-connect-chatgpt-build.log`。


## 使用说明扩充

用户指出仅有标题与画布名不足以理解操作，主面板据此增加各客户端的用途和三步流程：首次连接并授权、继续当前画布、提出具体创作需求。提供真实 MCP 地址及复制按钮，说明账号授权可切换自己的画布、写入前保存离开、额度消耗和生成结果保存位置。按实际地址提醒本机服务与云端访问限制。打开或复制不会自动发送任务。此处增加说明为用户明确要求，优先于默认减少辅助文字的界面规则。

沿用已有 Beui 控件，无新增依赖；保留原保存、权限和任务流程。桌面正文可滚动而底部操作固定，窄屏整体滚动；14px 正文和图标不变。

- `pnpm format` 和完整 `pnpm check` 通过：117 个 Web 测试文件、577 项测试、runtime 检查及生产构建。相关 helper/组件共10项测试，新增覆盖客户端说明切换和 MCP 地址复制；此前导演台测试失败未阻塞本次完整检查。
- 使用正式 Start/Go 路由和独立真实 PostgreSQL，正常登录并取得测试画布编辑租约。桌面1440×1000验证 MCP 地址复制反馈和键盘滚动；390×844验证无横向溢出、正文14px、底部操作可聚焦并滚动到视口内、切换 WorkBuddy 显示对应步骤。
- 弹窗作用域 axe WCAG2A/2AA 桌面和窄屏均0 violation、0 incomplete；未用实体触屏测试，未唤起外部客户端、未调用付费供应商。
- 日志与截图位于忽略的 `.runtime/agent-connect-guide-*`，完整检查日志为 `.runtime/agent-connect-guide-check-final.log`。
