# 秘塔 H3 接入验收（2026-11-06）

## 范围

独立秘塔供应商连接、MiniMax H3 内置模板、只读连接检查，以及正式媒体任务的提交、轮询和视频素材归档。
模板范围与部署方式见 [配置合同](../model-integration.md#2026-11-06秘塔-minimax-h3)。
当前支持文生视频与最多 4 张图片参考；音视频参考、首尾帧、再生成及批量输出未开放。

## 静态、类型与单元检查

- `pnpm contracts`：OpenAPI provider 枚举新增 metaso，TypeScript 契约重新生成；保留工作区原有契约改动。
- Oxfmt / Oxlint：只检查本次三个前端改动文件，通过。
- `pnpm --filter @opengencanvas/web typecheck`：通过。
- `pnpm go:lint`：通过，未扩展历史基线。
- `go test ./internal/apimart ./internal/models ./internal/generation`：通过。
- `go vet ./internal/apimart ./internal/models ./internal/generation ./internal/httpapi/__test__`：通过。
- `vitest run src/components/icons/__tests__/model-parameters.test.ts src/pages/canvas/__tests__/video-generation.test.ts`：2 文件、19 项通过。

新增协议测试覆盖 content 请求及参考图角色、大小写保留、只读余额检查、queued/running/succeeded/failed/cancelled、
错误 envelope、无效/不匹配 ID、未知状态、缺失/私网输出地址，以及不确定 POST 与明确拒绝的区分。
模型测试覆盖分辨率与时长组合、付费可选功能默认关闭、图片尺寸/比例及平台参考数量上限。

## 真实 PostgreSQL、River 与本地磁盘（上游模拟）

`TestMetasoH3Integration` 在临时 `opengencanvas_auth_test_*` 数据库运行，使用正式导出的 HTTP 路由。
验证 Goose 00052 约束、加密凭据保存、公开目录不泄露连接、普通用户不能改配置或测试连接、
配置版本冲突、保存与只读连接测试不生成、2K 长视频拒绝且不留任务、requestId 幂等且仅一个 River 作业、
任务与视频素材归属、连接停用阻止新任务、已接受任务继续使用原密钥快照、MP4 归档成功、未知提交不重发。

运行 `go test ./internal/httpapi/__test__ -run '^TestMetasoH3Integration$' -count=1 -v` 通过。
测试 DSN 从本地配置装入环境，不输出凭据；测试后删除临时数据库。

## 浏览器（正式组件与路由，上游模拟）

使用 agent-browser，前端在 3036，测试专用后端在 18194，真实账号登录、数据库、River Worker、画布批次保存和磁盘归档。
测试专用服务只在现有 `PLATFORM_UI_FIXTURE` 开关下运行，没有增加生产鉴权绕过。

- `/admin/providers`：新增连接的供应商选项存在“秘塔”；已有秘塔连接和 MiniMax H3 模型正常读取。
- 只读连接检查返回，模型显示名称修改后保存，整页刷新仍为保存后的名称。
- 正式工作台新建画布并添加视频节点，自动选中已发布 H3；公共 MiniMax 图标、比例、四档分辨率、时长、通道与优化开关正常展示。
- 通过键盘将时长滑杆调到 30 秒，选择 2K 后生成按钮禁用；调整为 768P / 4 秒后恢复。
- 输入提示词并显式点击生成，真实 River 执行模拟上游任务，节点出现可播放视频与下载操作。
- 整页刷新后，已保存的模型、参数和归档视频恢复，节点播放控件仍存在。
- 测试视频为仓库 1 秒 MP4 夹具；它不代表供应商实际生成时长或画质。

截图：`.runtime/metaso-h3-canvas.png`（忽略的运行产物）。测试后端未注册 Agent 能力接口，
画布曾出现“画布操作读取失败”；该夹具限制不影响本次验证的视频任务与保存链路，未将其计为 Agent 验收。
本轮没有运行全仓库构建或全量回归，检查限定在本次直接影响链路。

## 未验证

未提供真实秘塔 API Key，未向真实供应商提交计费请求；模拟成功不能证明账户权限、实际生成效果或上游收费。
本轮迁移仅应用到隔离测试库，未重启现有开发服务、修改已有业务连接或启用真实模型。
