# 团队与 Scope：第一阶段

本文记录第一阶段的实现边界。当前画布、媒体素材和生成任务已进入 [第二阶段](team-resource-scopes.md)，相应团队 scope 的 `resourcesAvailable=true`；下文第一阶段门禁描述作为历史记录保留。

本阶段保留邮箱密码、现有 Session/CSRF、管理员创建账号及全部个人资源。新增团队管理和统一授权上下文，不开放团队画布、共享素材、积分、节点锁或实时协作。

## 使用

平台导航「团队」进入 `/teams`。登录用户可新建团队；团队管理页为 `/teams/:teamId`。负责人可重命名、转交所有权、归档和恢复。非负责人可退出，负责人须先转交才能退出。归档保留成员与记录，撤销待接受邀请，团队只读；仅负责人可恢复。

管理者按已有账号邮箱发起站内邀请；收件人在自己的团队列表接受或拒绝，有效期七天。没有公开注册、自动创建账号、SMTP 邀请邮件或匿名加入链接。需要新账号时，仍由平台管理员通过原入口创建。这一版以已登录的目标账号绑定邀请，不引入另一套邀请密钥或身份系统。

| 团队角色 | 查看团队与成员 | 后续资源读写权限 | 邀请／管理编辑者、查看者 | 管理团队管理员 | 重命名／转交／归档／恢复 |
| --- | --- | --- | --- | --- | --- |
| 负责人 | 允许 | 读写 | 允许 | 允许 | 允许 |
| 管理员 | 允许 | 读写 | 允许 | 不允许 | 不允许 |
| 编辑者 | 允许 | 读写 | 不允许 | 不允许 | 不允许 |
| 查看者 | 允许 | 只读 | 不允许 | 不允许 | 不允许 |

表中的资源权限为统一权限模型，**团队资源消费者尚未开放**。`resourcesAvailable=false` 是明确的能力门禁，`scope.Resolve` 对团队资源 Write 也会拒绝，不能仅因 `permissions.write=true` 开放团队资源入口。个人 scope 不具有团队管理权限。平台 `admin` 身份不继承任何团队访问权。

## 数据和事务

Goose `00042_teams_scopes.sql` 新增：

- `teams`：`owner_user_id` 是负责人的唯一权威来源；`archived`、`version` 维护状态和并发版本。
- `resource_scopes`：个人为 `personal:<userID>`，团队为 `team:<teamUUID>`。CHECK、UNIQUE 与外键保证 kind、目标及 ID 一致；迁移为全部旧账号回填个人 scope，新增账号在原认证事务内创建个人 scope。
- `team_members`：每团队每账号一行；`role` 仅存 admin/editor/viewer，owner 从团队负责人派生。移除保留记录，重新加入递增 `version`，不清零代次。
- `team_invitations`：绑定已存在的目标账号，保存角色、发起人、状态和过期时间；一个账号在同一团队最多一个 pending 邀请。目标账号认证后接受；重复接受不重复创建成员，被移除后不能用旧邀请重新加入。
- `team_audits`：团队创建、配置、邀请、接受／拒绝、撤销、成员角色／移除、所有权转移，与业务写入同事务保存；记录结果团队版本，不记录凭据。

资源的 `owner_id`/`user_id` 本阶段继续作为归属权威，不进行批量转移，不把团队负责人伪装为请求账号，也没有第二份资源文档。Scope 注册表先统一身份与鉴权入口；后续资源归属迁移再为各消费者引入可写 `scope_id`、回填并核对跨域引用，完成后才放开相应团队资源。

团队写入先锁团队行，再读取当前成员；每次管理写入必须提交 `version`。旧版本返回 409，页面暂停写入，用户重新载入核对后再操作；不自动重发。客户端生成团队 UUID，创建使用 PUT，同 UUID、同负责人、同名称可以恢复未知响应。

`scope.Resolve(tx, actorID, scopeID, action)` 在业务事务中解析显式 scope，锁定有效账号及团队行，返回 actor、有效角色、成员版本、团队版本和权限。团队行 SHARE 锁使权限判定至业务提交之间的成员移除／角色调整不能穿插。调用方必须在相同事务中消费结果，不能把返回值当长期授权缓存。后续资源写入、River 接受事务、租约与协作服务沿用这一入口。

## API 与前端

合同以 `packages/contracts/openapi.yaml` 为准，TypeScript 由 `pnpm contracts` 生成：

- `GET /api/v1/scopes`、`GET /api/v1/scopes/:scopeId`：仅当前账号可访问的 scope；未知或其他账号的 scope 返回 404。
- `PUT/GET/PATCH /api/v1/teams/:teamId`：创建、读取、版本化修改。
- `POST /teams/:teamId/invitations`、`POST /teams/:teamId/invitations/:id/revoke`：邀请及撤销。
- `PATCH /teams/:teamId/members/:userId`：角色调整或移除；本人非负责人可退出。
- `POST /teams/:teamId/transfer`：转交给有效且未停用的成员。
- `GET /team-invitations`、`POST /team-invitations/:id/respond`：当前账号收件箱及接受／拒绝。

以上缩写路径均带 `/api/v1` 前缀。全部沿用 Go Session、服务端认证与写入 CSRF 校验。缺失 scope 的旧个人资源接口保持原合同；工作台画布列表显式发送个人 `scopeId`，所有画布接口收到 scope 时验证身份，团队 scope 返回 `team_resources_unavailable`，不会回退为个人资源。画布现有 owner、租约、revision、增量保存和任务绑定不变。

前端无全局可变「当前团队」会话；团队地址、请求和 Query key 显式携带团队／账号身份，工作台画布 key 包含账号和个人 scope。现有 Agent、Studio、上传、生成、连接器及音色继续走个人接口；加入团队不会扩大这些数据的访问权。

## 复用与后续

复用现有 Go 登录、GORM/Goose/PostgreSQL、TanStack Query/Router 和 Beui/Radix 控件，没有新增依赖、Auth SaaS、权限服务或数据库。四种固定角色由 Go 集中权限矩阵表达，避免维护两套身份或外部关系授权系统。

下一阶段逐项改造画布、素材、生成任务、Agent、Studio、文件、音色和连接器的资源 scope：读取、写入、下载授权、引用校验、请求幂等、任务快照、额度归属须一起迁移，不能仅改列表。团队资源可用后再接模型／参数积分与团队分配额度，最后接节点锁、在线状态和增量广播。当前画布仍采用整画布独占租约。

## 验证入口

`python3 tests/integration/test-teams.py` 创建并清理隔离 PostgreSQL，包含团队 API、权限、CAS、并发接受邀请、成员代次、读事务权限锁、失败原子回滚、个人画布隔离和历史账号 scope 回填验证。`TEAM_UI_DONE` 仅在测试中启动使用正式认证 handler 的临时服务器，不能作为生产鉴权绕过；浏览器仍走邮箱密码登录。

前端 `src/pages/teams/__tests__/use-team-action.test.tsx` 验证重复提交阻止、409 不重试、显式载入及账号隔离的失效范围。常规检查为 `pnpm format`、`pnpm check`、`go test ./...` 和 `go vet ./...`。本阶段不会触发上游生成。

本轮实际结果、完整旧集成脚本的未通过项及本地服务状态见 [第一阶段验收](verification/teams-scopes.md)。
