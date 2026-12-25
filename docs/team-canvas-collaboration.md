# 团队画布节点协作

2026-11-04：团队 scope 的 `/canvas/$canvasId` 接入多人编辑，采用先取得节点锁再修改的方式。不同成员可以同时修改不同节点；同一节点同一时间只属于一个页面。保留邮箱密码登录、个人空间与原有素材归属，积分仍走影子报价、预占和结算，不启用正式扣费。独立 Agent、3D-BOX 的资源范围不因本次改动扩展。

## 权限与交互

- 团队 owner/admin/editor 可编辑，viewer 可查看；平台管理员身份不代替团队成员授权。Go 每次读取、加锁、保存和接受任务均检查资源 scope、账户和有效成员身份。
- 个人和团队画布都按页面领取独立会话。同一用户的两个标签也按不同页面处理。个人画布使用[版本校验与合并](architecture.md#个人画布自动保存与多标签策略)，团队画布继续使用下述节点锁和实体版本。
- 选择节点时获取锁，修改、拖拽、生成、派生媒体操作均受该锁保护。被其他页面占用的节点仍可查看，输入与操作禁用，标题显示锁持有人。锁未被占用的连线端点可发起连接，实际提交前原子取得两个端点的锁。
- 批量操作必须取得全部受影响节点的锁；任一冲突整体失败。删除节点、变更连线和组成员关系同时检查相关端点、成员与实体版本。
- 在线成员与连接状态置于浮动控件，沿用已有 Tooltip/IconButton。共享光标显示其他页面的画布位置与账号名称；同一节点仍保持独占，不提供字符级共同输入。视口、选择和缩放属于当前页面，不通过团队保存互相覆盖。

## 存储与事务

权威数据仍为 `canvas_nodes` / `canvas_edges`，没有新增第二份可写图文档。Goose **00046** 增加：

| 表 | 用途 |
| --- | --- |
| `canvas_collaboration_sessions` | 页面身份、成员版本、页面代次和有效期 |
| `canvas_node_locks` | 节点独占锁、页面代次、递增 fence 和有效期；删除后保留 fence |
| `canvas_entity_versions` | 节点/边的单调版本及删除墓碑，既有实体回填为 1 |
| `canvas_change_events` | 已提交变更，每画布保留最近 100 个 revision |
| `centrifugo_outbox` | 原生 PostgreSQL 消费器的待推送通知 |

所有相关操作锁定同一 `canvases` 行。批量保存检查页面身份、有效成员版本、节点 fence、受影响实体版本；节点、边、素材引用索引、实体版本、画布 revision、保存回执、事件和 outbox 同事务提交。互不相关节点即使基于旧的全图 revision 也可提交，任一受影响实体变化则返回 409。名称修改仍要求当前全图 revision；团队保存不写 viewport。

新节点在创建事务获得当前页面的锁。删除留下墓碑，普通迟到写入不能重建节点。用户明确撤销删除时，先以 `restore: true` 重新领取墓碑节点的 fence，再以当前全图 revision 和实体版本恢复；边恢复也检查端点锁。恢复延续原版本序列，不重置为 1。

生成接受事务继续冻结模型/参数/加密连接策略、保存任务和 River 作业，并检查目标节点 fence、目标/输入节点与连线版本；任务绑定、节点版本、画布 revision 及协作事件在同一事务。Worker 继续只保存任务/素材，不写节点 data。远端同步保留本页未确认生成请求；旧任务回执不能替换较新的绑定，结果不能重建删除节点。原积分执行合同见[生成积分链路](generation-credit-lifecycle.md)。

## 同步与恢复

复用 **Centrifugo 6.8.3** 服务端和 **centrifuge 5.8.0** 浏览器 SDK。使用原生 PostgreSQL outbox 消费器，无 Redis、CRDT 或自写消息发布进程。WebSocket 发送画布已变更通知和临时光标；具体节点、边、素材信息由已有登录会话授权的 Go REST 接口读取。

浏览器从已确认 revision 拉取连续增量；事件不连续或超出保留窗口时重新读取权威快照，并与本地未提交编辑做三方合并。保存响应只确认本批次，不覆盖在途新输入；本地撤销记录投影远端修改，撤销自己的操作保留他人的更新。冲突暂停写入并保留恢复草稿。

每页串行保存，不确定响应复用原 requestId 和原请求体。同页网络恢复可重试该批次；刷新生成新的页面身份，先核对已提交回执，不把旧页面未确认批次改成新编号自动发送。401/403/404/409/423 暂停保存；权限或锁失效不能无限续期。IndexedDB 草稿仍按用户/画布/页面隔离，不是授权依据。

| 运行值 | 默认/范围 | 消费位置 |
| --- | --- | --- |
| 页面与节点租约 | 45 秒；每 10 秒续期 | Go canvas / persistence controller |
| 同步兜底 | 每 1.5 秒；WebSocket 恢复后补拉 | collaboration client |
| 权限刷新 | WebSocket 每 15 秒重新授权 | Go refresh proxy |
| 增量保留 | 每画布最近 100 个 revision | Go canvas transaction |
| 单次锁集合 | 1–1000 个不重复节点 | Go LockNodes |
| 在线成员返回 | 最多 100 个页面 | Go Sync |

正常释放仅匹配原 fence。页面异常退出最多等租约失效；新持有人取得更高 fence，旧释放和迟到保存不能影响新锁。成员变更、账户停用、团队归档/所有者变更在数据库事务内过期相关页面，并通过 outbox 断开连接；断开后必须重新授权，旧页面不能继续写入。服务不可达时有授权 REST 同步兜底；REST 也不可达时停止修改资格，保留草稿。

## 配置、部署与来源

| 配置 | 存储/默认/校验 | 生效与验证 |
| --- | --- | --- |
| `REALTIME_INTERNAL_URL` | 服务环境变量；默认 `http://127.0.0.1:8000`；仅 http(s) origin，禁止凭据、路径、query | API 重启；WS 反向代理；真实连接与权限集成测试 |
| `REALTIME_PROXY_KEY` | 服务端环境变量；显式配置长 32–128；省略时从现有模型加密密钥做独立域 SHA-256 派生 | API/sidecar 使用相同值并重启；仅内部代理认证，不回传浏览器 |
| `PUBLIC_URL` | 既有公开 origin | Go/sidecar 重启；WebSocket Origin 精确匹配 |
| `DATABASE_URL` | 既有数据库；sidecar 使用同库 outbox | 重启；真实事务/outbox 消费验收 |

`make env` 为新安装生成独立代理密钥；已有 `.env` 仅补齐缺失值，保留登录/供应商密钥与业务设置。配置不存入业务表，没有新的后台开关。Compose 配置静态读取环境；本地 sidecar 脚本用进程环境传递凭据，不打印值。内部 connect/refresh 端点要求私有代理头，连接元数据仅保存登录 token 哈希、画布与页面身份；客户端不能任意订阅或发布画布变更；只有经过 Go publish proxy 授权的临时光标允许客户端发送，用户/名字/页面代次由服务端补齐。

本地升级：停止旧 API，构建并执行 `make migrate`，启动新 API，再执行 `make realtime-local`（需 Docker）。`make realtime-stop` 仅停止本项目的本地实时容器。升级时旧团队整图租约作废；个人租约不受影响。00046 应用后不要混跑旧团队写入服务；数据库回滚属于单独运维操作。常规部署运行 `make env`、`docker compose up --build -d`，迁移先完成，再启动 Go 与 realtime。只有同域 `/api/*` 暴露给浏览器，Caddy 转发 WS；sidecar 无公开端口。开发 Vite 为相同路径提供 WS 代理。

镜像锁定 `centrifugo/centrifugo:v6.8.3@sha256:723aac6035075d62f5aba0e36a60be05d62019df86fe7a59f34857a6a099a10e`。当前配置为单 Centrifugo 实例与内存分发；横向运行多个实时实例前需要另行配置共享 broker/engine。多实例部署不在本次验收范围。

权威来源：[PostgreSQL consumer](https://centrifugal.dev/docs/server/consumers)、[connect/refresh proxy](https://centrifugal.dev/docs/server/proxy)、[服务端订阅](https://centrifugal.dev/docs/server/server_subs)。SDK 采用 MIT；服务端采用 Apache-2.0，许可随仓库记录。锁、权限、幂等和实体版本属于本项目 Go 业务，不由消息库替代。接口由 OpenAPI 生成 TypeScript 类型，运行验证见验收记录。

## 共享光标（2026-11-04）

沿用同一个 `canvas:<canvasId>` 通道，客户端只发送 `{type: "cursor", position: {x,y} | null, sequence}`。位置使用画布坐标，各页面按自身视口转换；姓名和箭头保持 14px，不随缩放改变尺寸、不拦截指针。团队查看者也可指示位置；个人画布不启用。

Go 的内部 `/internal/realtime/publish` 使用私有代理头、连接 meta 中的登录哈希、当前团队成员与有效页面会话授权，限制为本房间、有限坐标、递增正整数序号和 cursor 消息；拒绝伪造身份字段、跨房间、失权页面及画布变更消息。经校验后由原生 publish proxy 修改为权威身份并设置 `skip_history=true`。不写入 PostgreSQL、outbox、保存回执或积分表，无数据库迁移。配置增加 `channel.proxy.publish`，Compose 和本地脚本同步设置私有头与内部地址；升级需重启 API 和 realtime。官方合同见 [publish proxy](https://centrifugal.dev/docs/server/proxy#publish-proxy)。

发送合并至最多每 100ms 一次移动，同一页面只保留一个在途发布；静止时约每 4–6 秒续报，断线不缓存补发。离开画布、窗口失焦或后台页面发送隐藏状态；远端序号/代次过滤乱序，12 秒未续报自动移除。自身页面不重复显示，成员离开或连接重建清理远端状态。光标使用独立 Zustand store，不触发节点渲染、撤销历史、自动保存或 REST 增量拉取。光标失效不阻断原图保存。

共享光标定向验收见[验证记录](verification/team-canvas-cursors.md)。
