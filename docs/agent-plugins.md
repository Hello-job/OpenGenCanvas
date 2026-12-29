# Agent 插件：第一阶段

已实现统一插件管理后端，内置飞书只读插件；没有新增页面、远程 MCP 或桌面桥接。

## 使用流程

1. 部署前执行 `make migrate`，再重启 Go 服务。迁移为 `00065_agent_plugins.sql`。
2. `GET /api/v1/plugins` 读取目录及当前用户安装状态、连接状态、可用工具。
3. `PUT /api/v1/plugins/feishu` 添加或修改安装：

```json
{
  "version": 0,
  "enabled": false,
  "tools": ["feishu_connection", "feishu_read_document", "feishu_search_documents", "feishu_list_files"]
}
```

首次安装 version=0。后续编辑、移除及重新添加都用读取到的 installation.version。
新安装建议先保持停用；连接后显式保存 enabled=true。保存不访问上游，不进行生成。
版本冲突返回 409，读取核对后再提交，禁止自动重试写入。

4. 飞书授权、引导创建应用、补充权限与断开继续使用 `definition.connectionPath`
   指向的 `/api/v1/integrations/feishu` 既有接口，见 [飞书接入](feishu-integration.md)。
   凭据仍只有 `feishu_connections` 一份加密权威存储，不要求已有用户重新授权。
5. `POST /api/v1/plugins/feishu/test` 核对当前身份，必要时沿既有流程刷新 Token；
   不读取文档、不创建 Agent 任务、不执行媒体生成。测试成功不是业务任务成功。
6. 发起既有 `POST /api/v1/agent/runs` 时，可传 `pluginIds: ["feishu"]`。
   `pluginIds: []` 明确关闭；省略则沿用会话选择。会话原值为 null 时继承当前启用的安装。
   明确选择未安装或已停用的插件返回 403；不静默忽略。
7. `DELETE /api/v1/plugins/feishu` 携带 `{ "version": 当前版本 }` 移除安装。
   保留带版本的墓碑、飞书连接及历史结果；断开账号另外使用既有 DELETE 连接接口。

插件、会话和连接都按当前登录账号解析，不接受请求体中的 owner/userId。
用户不能选择或读取其他账号的安装/会话。配置写入沿用 Cookie、Origin 和自定义请求头校验。
新增 API 的完整合同及错误状态见 OpenAPI，TypeScript 类型由 `pnpm contracts` 生成。

## 工具与执行

内置工具名保持不变：查询连接、读取 Docx/Wiki、搜索文档、浏览云盘。
`plugins.NewBuiltin` 为适配器注册点；工具定义、飞书说明和调用转换归 `internal/plugins`，
飞书 OAuth、权限和上游业务规则仍归 `internal/integrations/feishu`。
Agent 根据冻结工具集合注入 Pi，模型调用沿既有内部 RPC 返回 Go，不新增公共任意工具执行代理。

有效工具取平台启用、安装启用、用户工具选择和飞书实时有效能力的交集。
读取工具可因 Docx 或 Wiki 能力之一开放，但执行具体链接时仍核对冻结的对应能力，
新增 Wiki 权限不能让接受于旧范围的 Run 读 Wiki。搜索结果的 readable 标记也受冻结范围限制。

新 Run 使用 pluginProtocol=1，冻结工具 Schema、说明修订、安装代次、平台版本与飞书授权代次。
会话 pluginIds 与运行、消息和 River 作业同事务保存；入队失败整体回滚。
Token 正常刷新不改变授权代次；重新授权、断开及替换应用会改变代次，旧任务不能使用新账号/新授权。
安装编辑、停用再启用、删除再添加、平台设置变化同样不能复活旧绑定，用户应发起下一轮任务。
新连接在同一聊天下一轮生效；不向已接受运行追加工具。

派发前和结果提交事务内均核对当前资格。网络请求在事务外，撤权不能撤回已发出的请求，
但在途读取越过撤权边界时不提交其文档结果。已完成 Step 重放只返回原回执，不再访问飞书。
工具结果继续复用既有 Step/Event 持久化，不创建第二份聊天记录。

迁移前接受的 Run 保留原工具名兼容，派发仍受当前统一安装/平台策略约束；
不为历史运行伪造已冻结快照。已有飞书连接迁入已安装/启用状态，实际能力仍受原授权与偏好限制。
后续新连接不会自动创建安装。旧聊天的下一轮使用新协议。
code 子任务、导演、3D 工作台和新外部客户端委托运行不获得插件权限；外部委托授权不等于其他应用授权。

## 权威配置

| 设置 | 来源与存储 | 默认/范围 | 保存与生效 | 消费与验证 |
| --- | --- | --- | --- | --- |
| 插件定义与工具修订 | 版本化内置 Go 适配器 `feishu-v1` | 仅实际实现的四个工具 | 随服务部署，新 Run 冻结 | 工具注入/分发；Agent 测试 |
| 平台启停 | `plugin_settings` | 飞书启用；布尔值 | 管理员 PUT `/api/v1/admin/plugins/feishu`，version 乐观锁；立即阻止后续准入/结果提交 | 权限与路由测试 |
| 用户安装及工具选择 | `plugin_installations` | 未安装，禁用；最多 32 个已知、无重复工具名 | 用户 PUT，移除 DELETE；version 乐观锁 | 目录、运行选择、调用资格；真实 PostgreSQL 回滚测试 |
| 会话选择 | `agent_sessions.plugin_ids` | null=继承启用安装，[]=全部关闭 | 创建 Run 时同事务保存，下一轮沿用 | 运行接受与跨账号/回滚测试 |
| 飞书授权与能力 | 原 `feishu_connections` | 原授权范围与偏好 | 沿既有 OAuth/偏好接口；原权限校验继续有效 | 原飞书测试与冻结范围测试 |
| 飞书授权代次 | `feishu_connections.grant_generation` | 迁移初值 1 | 授权完成/断开/替换应用递增；刷新不变 | 派发和结果复核；刷新/重连测试 |
| 调用边界 | Go 内置约束 | 30 秒超时，Run 最多 32 个外部工具，既有 256 KiB 工具结果上限 | 随部署；没有未接入的管理员参数控件 | 执行器和原工具预算合同 |

工具选择和飞书能力偏好是不同层次：选中某工具不授予缺失的飞书 scope。
首期插件目录是内置发布合同，没有虚构一个可编辑但运行不消费的插件模板后台。
动态定义/工具目录修订、MCP 和写入/付费工具留到后续阶段。

## 验证

```sh
python3 tests/integration/test-feishu.py
# 只验证修改影响的一侧：
python3 tests/integration/test-feishu.py --http-only
python3 tests/integration/test-feishu.py --agent-only
```

脚本创建并销毁独立 `opengencanvas_auth_test_*` PostgreSQL 数据库。HTTP 测试使用正式导出路由，
接受任务使用真实 River 入队但不启动模型 Worker；Agent 测试通过正式工具准入、加密快照和回执链路执行。
仅飞书 HTTP 由测试 transport 模拟，不增加生产鉴权绕过。迁移测试在事务隔离 schema 中验证回填及 Down/Up。
本阶段没有页面改动，不做浏览器验收；上述测试不代表真实飞书账号或真实模型端到端验证。
