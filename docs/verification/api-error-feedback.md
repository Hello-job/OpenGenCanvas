# 接口反馈与登录失效（2026-11-12）

## 原因与范围

本地网页运行在 `http://127.0.0.1:3030`，`.env` 的 PUBLIC_URL 残留为 `http://localhost:3032`。Go 写接口按精确 Origin 校验，导致 GET 正常而 Agent 提交、画布租约 POST 返回 403。已仅修正本地 PUBLIC_URL 并重启 API/实时协作服务，没有放宽来源校验。

共享 FormError 及 Agent/工作台请求错误移至 Beui toast。保留错误状态和交互禁用，弹窗消失不等于请求成功；原来的手动重试控件进入 toast。生成任务本身的持久失败/未知结果记录、请求幂等号和草稿恢复机制不变。

JSON、multipart 上传和同源素材请求共用 sessionFetch。仅本应用的会话 401 执行一次硬跳转到 `/login`，同时关闭 Google 自动登录；密码错误、Google 凭据错误、真实 403 不退出。SSE 的 auth_expired 共用处理。失败 POST 不自动重放，网络失败仍属于结果未知，不作为已拒绝删除待核对请求。

## 验证

- 定向 Vitest：会话失效并发跳转、错误密码/Google 凭据/403/外部 401 区分、真实 multipart 调用入口、取消请求、网络写入不重发；toast 去重、正文无内联错误、重试按钮；Agent 提交恢复、附件数量限制及素材读取。
- Web TypeScript、改动文件 Oxfmt/Oxlint 检查通过。未运行全仓回归或生产构建。
- 正式 `http://127.0.0.1:3030/` 浏览器路由：真实登录成功；仅拦截 Agent POST 返回模拟 403，顶部 toast 显示“没有权限执行此操作”，main 无 role=alert，提示词保留且登录未退出。
- 恢复真实 fetch 后，以空请求体调用 Agent POST，返回 400 invalid_agent_request（通过 Origin/会话校验，未创建任务）。实际退出当前测试浏览器会话，再走 accountRequest 读取，服务端返回 401 unauthorized，自动跳转 `/login`。
- 登录页真实错误密码验证：显示 toast“邮箱或密码不正确”，页面内没有错误段落，6 秒后自动消失；不会触发会话失效跳转。
- API/代理健康返回 ready。使用真实本地 PostgreSQL 会话，无数据库结构或权限规则更改；没有调用供应商，也没有验证付费生成。
