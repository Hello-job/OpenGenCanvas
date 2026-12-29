# HTTP API 目录

`router.go` 只创建 Gin 引擎、请求日志、错误恢复、健康检查，并安装账号/团队基础路由；`cmd/opengencanvas/main.go` 组装各业务路由。HTTP 路径、会话、CSRF、权限和业务事务合同保持一致。

`transport` 负责会话、来源校验、管理员权限、JSON 解析和基础错误处理。业务接口通过 `shared.AccountMiddleware` 绑定用户组和目录价格。网关直接使用 `transport.AccountMiddleware`，不读取积分或上架信息。

`gatewayapi.RegisterDirectory` 注册渠道、模型、批量导入和排序。`gatewayapi.Register` 注册协议发现、安装和采购接口。独立使用时将模型目录同时作为 `ChannelAdmin` 传入。OpenGenCanvas 在进程入口传入 `storefront.Service`，用于显示受影响的业务模型、阻止关闭仍被售价依赖的回执。删除、归档、复制、自动选路和用户目录由 `models` 注册，积分操作由 `credits` 注册。

业务黑盒测试调用正式注册入口和 `httpapi.New`。网关独立性测试只注册网关路由，在隔离库里验证没有业务表时的配置与采购流程。

真实数据库验证用 `python3 tests/integration/test-auth.py`，脚本负责隔离测试库的创建和清理。真实付费供应商及浏览器验证各自显式启用。

目录迁移、发现清单、回归范围和现有夹具限制见 [验证记录](../../../../docs/verification/httpapi-organization.md)。

`integrations/` 提供飞书用户连接、OAuth callback 与只读 Docx/Wiki 导入；业务在 `internal/integrations/feishu`，账户中间件仍来自 `shared`。与 `connectors/`（外部 Agent 连接 OpenGenCanvas）分开，不能互用访问令牌。合同见 `docs/feishu-integration.md`。

独立风格封面维护：`POST /api/v1/admin/image-style-previews` 仅管理员、个人空间、Count=1、有效风格可接受任务；仍为显式计费生成操作。用途登记与任务/计费/队列/回执同事务。普通任务入口没有可隐藏历史的用途字段；系统预览在作品与图片素材库的服务端分页前排除，原回执、按ID授权读取和计费审计保留。详见 `docs/image-styles.md`。
