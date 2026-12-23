# OpenGenCanvas 工程决策

- TanStack Start 负责页面、会话入口与 SSR。画布在浏览器挂载独立编辑器，React Flow 状态属于视图层。持久化的节点、边、修订及素材引用由 Go 和 PostgreSQL 管理。画布架构
- 保持模块化单体和同域网关。Caddy 负责转发，业务权限在 Go。独立后台使用同域会话并沿用相同 API 鉴权。[后台部署](admin-deployment.md)
- 业务记录与 River 作业共用数据库事务。Goose 和 River 使用各自迁移历史。监听连接需要直连 PostgreSQL 或 session pooling。[数据库实现](../apps/server/internal/database)
- 实时画布通知使用 PostgreSQL outbox 和 Centrifugo。写入权限、节点锁和实体版本由服务端决定，个人画布使用编辑租约。[协作合同](team-canvas-collaboration.md)
- 升级 Nitro 时重新验收 SSR、同域代理和部署构建。PostgreSQL 本机兼容性、目标镜像运行和真实供应商付费请求分别记录。[验证记录](engineering-validation.md)
- 第三方 UI 复用沿用现有设计、授权和可访问性要求。组件来源
- 生成任务的配置快照、计费 POST 恢复、素材归档和画布恢复详见[模型执行合同](model-integration.md)。

依赖版本见 [pnpm 锁文件](../pnpm-lock.yaml) 和 [Go 模块](../apps/server/go.mod)。运行和验证入口见 [README](../README.md)。
