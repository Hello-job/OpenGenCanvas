# Agent 本地迁移与运行验证

2026-10-23。用户授权：应用迁移、重启服务，并用后台配置的 DeepSeek 验证真实会话与工具调用；Agent 页面不动。

## 已完成

- 从本地 `.env` 指定数据库读取迁移版本，原版本为 00006。
- 迁移前生成本地私有数据库备份，存放于 `.runtime/agent-live/before-migration.dump`，文件权限 0600。备份含账户与加密配置，不应公开或提交。
- 应用 Goose 00007、00008、00009，当前版本 9。00009 是已有图片上传迁移；本次未改其内容。
- 逐表比较迁移前后已有数据摘要：供应商连接 1、发布模型 1、图片任务 4、图片素材 2、画布 1、节点 5、边 4，原配置及媒体/画布数据未变化。
- 编译 Pi TypeScript 运行时和当前 Go 服务。8088 原无监听服务，现已启动 API/River，并配置编译后的 Pi 入口。前端 3030 保持原进程，未修改 Agent 页面。
- Go 健康检查 ready，River smoke 事务入队/执行通过。未登录访问 Agent 接口返回 401，未新增鉴权绕过。

## 真实 DeepSeek 验证尚未执行

迁移后查询 Agent 专用 `openai-compatible:chat` 模型结果为空；当前本地后台没有已保存的 DeepSeek 推理连接和模型。这里与 APIMart 媒体配置严格区分：现有 APIMart/Seedream 是媒体链路，不用于 Agent 推理。

配置入口已于 2026-10-24 独立为 `/admin/agent?tab=connections`（地址、密钥）及 `/admin/agent?tab=models`（型号、DeepSeek 兼容预设），执行目录仍是 `/api/v1/agent/models`。后续需要在本地后台保存有效地址、密钥、上游型号及能力配置并启用，或明确实际已有 DeepSeek 配置所在的其他后台。密钥直接录入后台，不写入验证文档或聊天。

本轮未创建 Agent 运行、未调用 DeepSeek、未产生模型测试费用。待配置可用后，按原授权执行一次真实会话和 `save_creative_draft` 工具调用，核对模型步骤、草稿落库与公开输出。


## 2026-10-25：真实连接与型号核验

- 后台已有启用的 `deepseek-flash`，兼容预设目前为 `openai-chat-v1`，输出字段为 `max_completion_tokens`；与本次用户指定的 `deepseek-chat` 不同。
- 使用已保存的加密连接，经项目现有出站客户端请求官方 `GET /models`，返回 HTTP 200；实际列表为 `deepseek-flash`、`deepseek-v4-pro`，均返回 context_window=1048576、max_output_tokens=393216。未输出密钥或请求头。
- [官方更新记录](https://api-docs.deepseek.com/updates/)说明旧名 `deepseek-chat`、`deepseek-reasoner` 于 2026-07-24 停用；[当前模型文档](https://api-docs.deepseek.com/quick_start/pricing/)也仅列现行型号。
- 该检查仅证明连接鉴权及模型列表读取成功，不代表会话或工具执行成功。尚未更改配置、创建运行或发起生成 POST；等待用户确认使用已保存的 `deepseek-flash` 后，修正 DeepSeek 兼容预设并继续真实验证。Agent 页面及媒体链路未修改。
