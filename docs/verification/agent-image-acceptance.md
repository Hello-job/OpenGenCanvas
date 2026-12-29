# Agent Harness 图片成果验收

2026-11-18。对应 P0 的 H0b.1、H1b.1、H2b.1、H2c.1。[功能清单](../agent-harness-completion-plan.md)

## 正式接口与持久化

用正式 Agent、画布批量保存、媒体批量批准、素材下载接口，运行真实 PostgreSQL（Goose `00068`）、River、Pi Node 进程及本地素材存储。推理与生成供应商 HTTP 由测试 transport 模拟。

| 成果 | 要求 | 下载后从 PNG 读出的尺寸 | 验收 | 画布保存 |
| --- | --- | --- | --- | --- |
| 第 1 张 | 1024 × 1024 | 1024 × 1024 | 通过 | 已保存 |
| 第 2 张 | 1024 × 1024 | 960 × 1024 | `image_dimensions_mismatch` | 已保存 |

- 两张图都保存实际归档素材，保留原参考图。两个生成请求均关联正式上传和保存的同一张参考素材。其他账户不能读取本 Run 或下载其成果。
- 两张图都归档后，运行仍等待画布保存。过期版本的保存返回 409，运行继续等待。正式批次保存生效后，`ogc_create_media_batch` 写入 `isError=true`、`complete=false` 和逐项回执，运行以 `blocked / agent_image_acceptance_failed` 结束。
- 模拟上游接到两次生成 POST，每张图各一次。回放原批量决定及 Run 请求复用原编号，无额外派发。错误尺寸出现在正式回执后，没有后续模型回合。改变原请求的要求返回 409。
- 独立创作的两张合格图正常完成。少报一张的工具调用被拒绝，提交有效批次后的第二次批量请求也被拒绝。推理模型直接结束且未生成任何图片时，Run 为 `blocked / agent_image_acceptance_incomplete`。
- 普通单张生成沿原合同成功完成，响应只在有图片验收要求时提供 `imageRequirement` 和 `imageAcceptance`。
- 使用真实 PostgreSQL 持久化一条与原要求冲突的压缩摘要，验证原指令被移出模型历史后，启动提示和服务端准入仍使用冻结的两张、1024 × 1024 条件。此场景直接调用压缩保存逻辑。

## 浏览器

Chrome 打开正式画布路由和隔离数据库中的 Agent 会话。核对「第 2 张 · 尺寸不符（960 × 1024，要求 1024 × 1024）」、运行验收失败消息、两张已加载的缩略图。刷新后错误序号与尺寸仍可见。截图在 `.runtime/agent-image-harness-browser.png`。

## 复现与边界

```sh
python3 tests/integration/test-agent-harness.py --run '^TestAgentImageAcceptance'
python3 tests/integration/test-agent-harness.py --browser
```

固定数据在 `tests/integration/fixtures/agent-harness/image-acceptance.json`。逐图报告在 `.runtime/agent-harness/image-report.json`，其中的运行、步骤和素材 ID 属于一次性数据库。浏览器模式使用 API `18191`。Vite 的 `API_INTERNAL_URL`、`API_PROXY_TARGET` 都指向 `http://127.0.0.1:18191`，`PUBLIC_URL` 为 `http://127.0.0.1:3038`。验证后触碰 `.runtime/agent-image-harness-ui.done` 结束夹具、清理数据库。

本轮在隔离环境验证，现有开发实例未迁移或重启。真实供应商出图、付费验证、视频验收和任意自然语言约束提取另按清单跟踪。接口与部署合同见 [图片成果验收](../agent-runtime.md#图片成果验收)。

定向 `go vet`、Web 类型检查、改动前端文件的格式和 lint 检查通过。全局 Go lint 仍有 `mediaOptions`、`compileAgentOps` 和 `canvas_tools.go` 的既有问题。另跑旧 `TestAgentMediaIntegration` 时，旧夹具的画布提交 URL 缺 `canvasId`，被现有作用域 middleware 拒绝为 404，未走到夹具期望的版本冲突 409。新的正式 HTTP 用例已携带画布作用域，并覆盖过期版本 409。
