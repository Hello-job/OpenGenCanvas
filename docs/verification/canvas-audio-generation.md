# 单音频节点：语音、音乐与音效生成

日期：2026-10-30。第五批完成三模式生成、模式草稿、按序多结果、结果选择及生成记录。始终使用一种 `audio` 节点；音色库/收藏/录音或上传克隆、Suno 自定义歌词/Persona/Max 等扩展及 3D 导演台不在本批交付范围。

## 使用与合同

部署前执行 `make migrate` 到 Goose 00031，重启 Go 服务。在后台「生成模型」选择已有 APIMart 连接，分别添加并启用 GPT-4o Mini TTS、Suno V6 和 Suno 音效模板。启用、保存、连接测试、模式切换和轮询均不创建计费请求。添加一个音频节点，在编辑器内选语音/音乐/音效，再显式点击生成。

模板的默认值、合法范围、来源和消费模块见 [音频模型配置](../model-integration.md#2026-10-30音频三模式模板)。语音固定 WAV、六种官方音色及语速；音乐为 Suno 灵感生成/纯音乐，音效为单次/循环，后二者固定 MP3。本批复用已有模型覆盖、版本冲突和加密连接配置，未自动启用生产模型或修改用户已有开发服务。

`data.audio` 仅保存 mode 与最多两个非活动模式草稿；活动 prompt/generation 仍使用节点原字段。切换模式保留提示词、模型修订、参数和已有输出。任务输入、读取和画布保存继续校验账户、owner、revision、session 与 lease generation；请求体必须与同一画布锁下读取的已保存节点完全一致。仅开放文字输入与已有裁剪来源边。

`POST/GET /api/v1/audio-tasks` 与单任务读取复用既有媒体任务表和 River 队列；任务、预留、last_task_id 和队列作业同事务。Goose 00031 增加 audio_mode、音频任务素材关联和有序输出表；就绪检查要求新结构。存在音频任务或模式草稿时拒绝直接回退迁移。

同步语音先将完整 PCM16 WAV 写入冻结存储位置，再加密提交归档检查点。检查点失败后的恢复仅读取原稳定对象，不再调用生成；无对象证据的提交保留 uncertain。异步音乐/音效只查询音乐任务地址，unknown 保留同一上游 ID。URL 只保存于加密检查点，输出下载不带供应商认证/自定义头，不根据 URL 后缀改 MIME。

每个输出最多 32 MiB、异步最多 17 个，接受前保守预留配额，得到清单后收敛；有序归档逐个核销，部分失败仅重试未完成项。全部归档完成才成功。task.result 为默认首个结果，节点所选结果单独通过 outputSelection 和 assetId 同批保存；Worker 不写节点 data。新输入、更新模式、较新任务或已删除节点不会被结果覆盖或重建。

## 静态与单元检查

- `pnpm contracts` 同步生成类型；`pnpm format`、`pnpm check` 通过：69 个 Web 测试文件、343 项测试，9 项 Agent Runtime 测试，lint、tsc 与生产构建通过。构建保留既有大分块提示。
- `go test ./...`、`go vet ./...` 通过；该命令中未设置测试数据库的集成用例会跳过，真实数据库验收另列。
- 新增前端测试覆盖三模式独立草稿及模型参数保存/恢复、真实提示词编辑入口、模式与文字长度约束、结果选择、晚到结果保留新输入和删除保护。
- 新增协议测试拒绝空结果、非法地址、未完成结果和非法标题；unknown 保持查询语义，语音二进制读取中断保留不确定状态且只请求一次。已有图片/视频、音频上传/裁剪和完整分层前端测试通过。

## 真实 PostgreSQL、River 与模拟上游

每轮新建独立 `opengencanvas_auth_test_*` 数据库，运行当前 Goose/River 迁移并在结束后删除，没有迁移开发数据库。使用 `-race` 执行：

- `TestAudioGenerationIntegration`：真实 HTTP 路由、事务队列、Worker、存储和账户权限；模拟上游返回完整 WAV/MP3 文件。
- `TestAudioToolsIntegration`、`TestModelsIntegration`：音频素材/裁剪、配置权限、CAS、模板覆盖与私密配置回归。
- `TestImageGenerationIntegration`、`TestImageOperationsIntegration`、`TestMediaUploadIntegration`：原媒体生成/保存、完整分层/扩图/多输出、未知 POST 和素材上传回归。

以上均通过。新增音频用例具体核对：跨账户 404、旧租约 423、模式与已保存输入失配 409、同 requestId 同输入恢复原任务、不同输入 409、音频任务不会从图片接口返回。故意拒绝 River 插入，验证任务、预留和节点绑定整体回滚。

语音接受后停用连接并轮换密钥，历史任务仍使用原加密快照完成；进一步拒绝归档检查点更新，验证字节已先落盘，真实 River 重试后仅从原文件归档、计费 POST 总数仍为一次。音乐第二个结果下载失败时任务不暴露半成品成功；恢复后全部输出顺序与稳定 ID 正确，生成 POST 不重复。unknown 异步状态及未知计费 POST 均不触发重发。结果选择在真实 batch 后读取恢复，Worker 完成后节点输入/素材字段仍由画布保存负责。

## 正式浏览器路由

使用独立 agent-browser 会话，Vite 3134 + 隔离 API 18195，正式登录、Start 路由、Go 服务及真实数据库/队列；供应商为测试 Transport，无保存响应模拟或生产鉴权绕过。

1. 一个音频节点依次切换三种模式，提示词和模型分别恢复；语音选择 nova、语速 1.25，正式任务读取的有效参数一致，返回已归档 WAV，原生播放器读取 2 秒。
2. 切换音乐生成两个有序 MP3 结果，选中第 2 个，正式 GET 的 outputSelection/assetId 一致；刷新后仍显示第 2 个与原音乐草稿。
3. 同一节点切换音效，恢复独立提示词，通过 Suno 音效模板完成任务并归档两个 MP3；全过程画布只有一个音频节点。生成记录可显示原生音频播放器及授权下载。
4. 390×844 视口中音频编辑器位于 x=12..378，宽 366px，约 y=392..602；模式、模型、参数、生成与展开按钮高度均为 32px，生成按钮可见。模式选择器可打开并 Escape 关闭，页面无水平溢出；浏览器脚本错误为空。

截图和日志在忽略目录 `.runtime/audio-generation/`，最终前端检查为 `.runtime/audio-generation-check-final.log`，Go 检查为 `.runtime/audio-generation-go-test-final.log` / `.runtime/audio-generation-go-vet-final.log`。没有真实供应商凭据与付费生成验证，未声称真实音色效果或实际音乐质量通过。
