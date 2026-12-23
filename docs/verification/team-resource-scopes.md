# 团队资源归属第二阶段验收

日期：2026-11-04。范围及升级方式见 [团队资源归属](../team-resource-scopes.md)。

## 静态、单元及构建

- `pnpm contracts`、`pnpm format`、`pnpm check` 通过，涵盖格式、Oxlint、TypeScript、121 个 Web 测试文件／597 项测试、Agent/Scene runtime 测试及生产构建。
- `go test ./...`、`go vet ./...`、Go API 编译及 `git diff --check` 通过。普通 Go 检查未设置 TEST_DATABASE_URL，数据库结果以下列隔离集成为准。
- 新前端测试覆盖未确认批次遇到 403／404 保留并暂停、查看者只读、操作上下文绑定正式 scope；未载入 scope 时不请求历史，载入历史不触发计费 POST。素材接口测试验证 scope／kind／cursor 传递。
- 没有新增依赖，保留原认证流程。源码与 OpenAPI 同步，生成文件通过正式生成命令更新。

## 真实 PostgreSQL、River 与模拟上游

`python3 tests/integration/test-resource-scopes.py`（`make test-resource-scopes`）逐组创建并删除隔离 PostgreSQL，使用 `go test -race`，八组全部通过：

1. `TestResourceScopesIntegration`：团队／个人／跨团队集合；图片、视频和音频上传；查看者读取及下载；平台管理员不能越权读取；跨 scope 素材引用整体拒绝；成员可引用另一成员创建的同团队素材；同账号 requestId 的输入与 scope 约束；只读写入拒绝；队列插入失败使任务、预留与节点绑定同时回滚；租约绑定实际账号、被移除持有者不能占用、接管与代次保护。
2. 同一 fixture 中，图片／视频／音频任务经真实 River 队列完成模拟上游请求及真实本地归档。接受后移除创建人、归档团队、轮换并停用连接，作业仍使用冻结配置完成，产物 scope 和原 actor 正确；失权成员不能读取，查看者可读取；Worker 不覆盖新草稿或重建已删节点；复合外键拒绝产物 scope 篡改。
3. `TestResourceScopesMigrationPreservesPersonalData`：新建真实旧版库执行 Goose 至 42，写入旧账号、Session、画布、三类素材、任务、预留、租约和保存回执，再升级 43。原 ID、owner、输入、哈希、加密快照、revision 和登录均保留；个人 scope 正确回填；无账号绑定的旧租约失效并递增代次；原回执恢复信息保留。
4. 六组个人媒体回归：`TestImageGenerationIntegration`（含画布持久化）、`TestMediaUploadIntegration`、`TestImageCropIntegration`、`TestAudioGenerationIntegration`、`TestImageOperationsIntegration`、`TestRepaintIntegration`。

另以逐组独立数据库运行 `TestScriptTasksIntegration`、`TestDirectorTasksIntegration`、`TestStudioIntegration`、`TestVoiceLibraryIntegration`，四组均通过，验证保留的个人业务仍可运行。第一阶段团队／认证独立集成也已回归通过。此前第一阶段完整旧 `test-auth.py` 的未通过项仍见 [第一阶段验收](teams-scopes.md)，没有将其记为本阶段通过。

日志位于忽略目录 `.runtime/team-scope2-resources.log`、`.runtime/team-scope2-agent-regression.log`、`.runtime/team-scope2-check.log` 和 `.runtime/team-scope2-go.log`。上游由测试 HTTP transport 模拟，无真实供应商付费请求。

## 正式路由浏览器

使用独立数据库、真实 Session/CSRF handler、真实 API 与 River、正式 Start 页面，通过邮箱密码登录负责人、编辑者、查看者三个独立浏览器会话。没有生产鉴权绕过。实测通过：

- 切换团队空间，创建团队画布，重命名并保存；刷新后名称、素材引用保留；返回工作台时保留团队 scope，切回个人空间后团队画布不出现在个人列表。
- 从团队素材库插入素材，编辑者上传图片形成新节点；负责人重新载入后能看到另一成员上传的节点。
- 在团队画布主动提交图片生成，模拟上游完成；生成记录显示本次及其他成员的团队任务、三类媒体历史，结果可下载并持久化。
- 查看者能读取画布和团队素材库；名称为 DOM readOnly，添加与生成入口不可写，没有接管按钮，素材按钮改为查看。
- 两个编辑账号保持整画布独占；负责人确认「在此处编辑」后接管，另一成员重新载入后显示接管入口并停止写入。没有并行节点编辑。
- 390×844 窄屏无页面横向溢出（scrollWidth=390），名称字体 14px；桌面素材弹层可选择种类，原公共控件支持键盘。未做实体触屏测试。
- 三个会话没有浏览器运行错误。工作台 axe WCAG 2A/2AA 为 0 项违规，关闭／展开 Select 有一项 ARIA 人工检查提示；画布检查保留已有 React Flow attribution 链接颜色对比度问题，不能宣称全画布无无障碍问题。

截图：`.runtime/team-scope2-canvas.png`、`.runtime/team-scope2-viewer-mobile.png`。浏览器测试 fixture 通过结束标记正常退出，API 18243、Vite 3043、三个测试浏览器及其隔离数据库已清理。

## 本地运行环境

更新前确认媒体、Agent 与 River 均无活动任务。本地数据库当时已处于迁移 43；保留当时 API 进程完整环境和工作目录，优雅停止后使用本轮验证的二进制执行幂等迁移检查并重启，未覆盖其他本地业务改动。没有将凭据写入脚本、日志或浏览器缓存。

重启前后画布 ID／创建人、节点 data、三类素材 ID／创建人、任务 ID／发起人／请求哈希，以及账号和团队数量摘要一致；既有媒体和画布均保持个人 scope。API ready=200，未登录 scopes=401。原 `http://localhost:3030/` 和 API 8088 保持运行，前端无需更换登录方式。

本地日志为 `.runtime/team-scope2-live-api.log`，摘要为 `.runtime/team-scope2-live-before.json` 与 `.runtime/team-scope2-live-after.json`。本阶段没有加入积分、额度分配或实时画布协作。
