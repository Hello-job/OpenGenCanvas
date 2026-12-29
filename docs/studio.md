# 独立 3D-BOX

入口为平台导航的 3D-BOX：`/studio` 管理项目，`/studio/{projectId}` 为全屏编辑器。功能由本仓库独立实现；LibTV 的公开页面与行为仅作为研究参考，没有复制其商业前端源码。

## 已接入的功能

- 创建、重命名、打开和删除自己的项目；对象树、选中、移动/旋转/缩放、材质、灯光、环境与机位属性，撤销/重做。
- 私有 GLB 导入，保留层级和 AnimationClip；Draco/Meshopt 解码；所有引用必须属于当前用户及项目。GLB 限 30 MiB、5000 节点、30 万三角形、128 个动画、600 秒，拒绝外部 URI、非法访问范围及循环节点。
- 独立场景编码 Agent：读取冻结场景、生成完整 Three.js 场景代码、隔离构建真实动画 GLB，或准备类型化的手动编辑。沿用已启用的公开聊天模型；参考图要求模型声明支持图片。
- 三维动画时间线、相机镜头、环绕/推进/升降及顶视手绘路径，路径点编辑、目标和缓动；帧采样用于预览与导出。
- PNG 截图，GLB 导出；WebCodecs + Mediabunny 按固定 30 fps 导出 1280px MP4/WebM，无音轨。支持取消。浏览器编码能力不足时显示真实错误，不降级成计时录屏。
- 场景截图上的画笔、箭头、矩形、圆形、文字标注，合成 PNG 归档为授权参考图，由用户提交给 Agent。
- PostgreSQL 版本检查、串行幂等保存、独立页面 IndexedDB 草稿、在途编辑保留、刷新后核对回执与显式恢复；409 暂停写入并允许导出草稿。读取失败不开放编辑。

不提供未鉴权的公开分享链接；素材下载继续检查所有权。独立模块与原有画布 3D 导演台各自保留，当前导出文件可供其他软件或画布上传使用。未接入外部模型库、贴图搜索、商业模型授权或云端视频渲染；AI 的建模质量取决于所选聊天模型，不承诺等同 LibTV 的具体模型效果。

## 数据与执行

`studio_projects.document` 是独立场景文档，保存私有基础 GLB ID、生成代码、手动对象、覆盖、运镜与镜头。它不是画布的第二份可写整图；原有 `canvas_nodes`/`canvas_edges` 权威存储不变。`studio_assets` 复用平台私有本地/OSS/COS 存储和账户上传/容量策略；数据库保存素材 ID、归属和内部存储定位，公开响应只给授权路由。项目软删除后其素材读取失效，保留归档占用以便历史任务追溯。

`studio_receipts` 按用户和 requestId 去重，请求体变化返回409。项目更新、revision 和回执同事务。不同页面同时编辑时依靠服务端 CAS 拒绝旧版本，不自动覆盖。

Agent 使用单独的 `studio_project_id` 会话；接受任务时冻结场景、模型修订及场景构建镜像摘要，沿用现有 Agent/River 同事务提交和加密执行快照。三个专用工具为 `studio_read_scene`、`studio_build_scene`、`studio_edit_scene`；通用生成、外网或文件工具不开放。Worker 只准备私有资产或编辑文档。执行时按基础GLB ID及源码判断输入是否失效，手动相机、对象覆盖、路径、镜头等编辑不终止生成。构建在项目锁内核对底层输入，并使用当前revision归档，接受时的执行快照保持冻结；新编辑器的实时读取回执返回实际读取时的baseRevision，提案另带readStepId绑定该基线。

浏览器从本轮已成功的`studio_read_scene`回执获取合并基线。构建结果只替换基础GLB和源码，保留当前手动编辑；编辑文档按对象ID及字段三方合并，用户在任务接受后的修改或删除优先。拖动过程中暂缓自动应用，松手后通过原串行保存接口提交，继续保留在途新编辑及409保护。底层模型/源码已被另一次生成替换时保留结果待预览，不自动覆盖；旧回执缺少合并基线时仍要求严格版本匹配。新编辑提案即使revision增加也可按对应读取基线合并；已应用run ID与场景同批保存，防止刷新后重复应用。旧的无readStepId编辑提案仍要求严格版本匹配或显式预览。

模型 POST 结果未知时，原请求及 requestId 保留在 IndexedDB；恢复只核对服务端，不自动发第二次付费请求。用户可显式重发同一个原请求。手动“构建场景”不调用聊天或图片/视频供应商，但会消耗本机隔离运行资源。

## 运行配置

先应用场景迁移 `00037_studio.sql` 和输出策略迁移 `00040_studio_output_budget.sql`，构建 Node Agent runtime，准备隔离镜像，然后重启 Go API：

```sh
make migrate
make studio-sandbox
make api
```

| 配置 | 默认值 | 来源、校验与消费 |
| --- | --- | --- |
| `STUDIO_DOCKER_BIN` | `docker` | 部署环境；Go 只通过该命令启动固定隔离参数，不接受客户端覆盖。 |
| `STUDIO_SANDBOX_IMAGE` | `opengencanvas-scene-runtime:local` | 部署环境；禁止空白和以 `-` 开头。接受 Agent 时解析为 sha256 image ID，已接受任务沿用原镜像。 |

配置仅存部署环境，重启生效。`GET /api/v1/studios/capabilities` 读取构建器和 Agent 实际可用状态；镜像不可用时，在接受新 AI 任务前返回503，不先调用模型。构建器是 `apps/scene-runtime`，镜像内固定 Three 0.184.0；`vm` 超时仅是便利检查，安全边界是实际 Docker 容器。

每次构建使用无网络、无宿主挂载、只读根目录、非 root、无 capabilities、`no-new-privileges`、512 MiB、1 CPU、32 PIDs、16 MiB 临时目录、20 秒上限。构建代码不在 Go/Node API 宿主执行。输出经 Go 再次校验并归档。

API 容器包含 docker-cli，但生产部署仍需配置可访问且已构建镜像的隔离 Docker daemon。推荐专用于场景构建的 daemon，使用 Docker 标准 TLS 配置；凭据只放部署环境/证书目录。默认 Compose 不授予宿主 docker.sock 权限，也不会自动创建高权限 daemon。若没有构建服务，手动编辑/导入/导出仍可用，AI 与代码构建暂停。

## 验证方式

`pnpm check` 覆盖格式、lint、类型、前端/两个 Node runtime 测试及生产构建。Go 执行 `go test ./...` 与 `go vet ./...`。`STUDIO_SANDBOX_TEST=1 go test ./internal/studio -run TestSandboxIsolation` 使用真实 Docker，测试生成、死循环及只读文件系统拒绝。

`TEST_DATABASE_URL` 必须指向 `opengencanvas_auth_test_*` 独立 PostgreSQL；`go test ./internal/httpapi/__test__ -run TestStudioIntegration -v` 验证真实迁移、账户登录、越权、保存原子回滚、幂等/篡改/冲突、私有 GLB、Agent 队列事务、真实 Node 执行器和真实容器。只有聊天供应商通过测试 Transport 模拟，不声称真实供应商付费验证通过。浏览器验证记录见 [3D-BOX 验收](verification/studio.md)。

Mediabunny 1.63.0 为 MPL-2.0，未修改其源码，许可保留在 `docs/licenses/mediabunny-MPL-2.0.txt`；对应源码见其 [v1.63.0](https://github.com/Vanilagy/mediabunny/tree/v1.63.0)。Three 为 MIT。Draco 解码器从固定 Three 依赖原样发布，按 Apache-2.0 保留许可和上游说明；不格式化或修改生成的解码器。


2026-11-03 输出限制修复：后台 `task.studioOutputTokens` 默认32768，仅控制新的3D-BOX请求；仍受模型能力和上下文预算限制。普通Agent继续使用原有输出预算；旧快照未声明此字段时保持原预算。新默认DeepSeek V4场景协议使用直接代码模式，显式思考强度继续遵循管理员设置。界面把截断错误转成中文，并允许恢复提示词重新编辑；按钮不会提交模型请求。详见 [平台策略升级](platform-settings.md#3d-box-输出预算升级00040)。


2026-11-03 播放与共用Agent界面修复：旧构建中的根相对镜头轨道可能丢失glTF目标节点。播放器仅在“明确的镜头动画 + 唯一机位”条件下兼容绑定；对这类旧轨道起始朝向与相机相反的情况，纠正Object3D(+Z)与Camera(-Z)朝向差异，不改写原GLB或用户项目文档。新构建器拒绝不能导出的轨道绑定，Go同时要求动画通道含有效目标节点。播放优先使用有效镜头或动画机位；重复采样同一时刻保留动画姿态，避免暂停、拖动时间线和捕获重置位置。右侧直接复用画布Agent的回答、工具流程、Markdown、状态、消息滚动与输入组件。

## 当前场景 Agent 往返（2026-11-03）

新编辑器提交 `studio.liveScene=true`，服务端将其冻结到任务快照。`studio_read_scene` 使用已有 `agent_steps` 和 `agent_runs.wait_kind=studio_scene` 持久暂停，释放执行 Worker。前端等当前拖动结束，经原 `StudioPersistence.flush()` 确认保存后，调用 `POST /api/v1/studios/{id}/agent-runs/{run}/scene-read`。请求含 sessionId、stepId、requestId、projectRevision，以及选中对象、当前相机、时间和最多32个对象的运行时观察；优先选中对象及相机，不将此列表当成完整场景清单。

服务端从所属项目读取最新权威文档，不接受客户端上传另一份可写文档。客户端观察附带editorRevision，不能代替权限或文档版本。响应前又保存了相机变化时读取最新文档；真正替换底层GLB/源码才终止不兼容任务。身份、步骤、等待状态、取消和期限均在服务端核对。工具回执、消息事件、执行代次和River续跑同事务，失败整体回滚；相同请求只确认一次，未知响应可重发原体，刷新后从任务记录恢复待处理读取。关闭编辑器时保持持久等待，沿用24小时等待期限。

`studio_edit_scene` 优先接收 `operationsJson`，格式为 `{ "operations": [{ "collection": "entities", "action": "upsert", "id": "camera-id", "changes": { "fov": 70 } }] }`。允许的collection为entities、overrides、paths、shots；action为upsert/delete。对已有对象仅提交变化字段，新对象需完整字段，delete使用空changes。仍兼容完整documentJson，两者只能提供一个。补丁在对应读取基线上准备，经文档与素材归属校验，不直接写项目。

结果合并使用readStepId对应回执；并发初次覆盖同一导入相机时，利用该回执中的相机观察区分位置与FOV等独立变化。`document.appliedRunIds` 最多保留256条，跟场景同事务保存；撤销对象编辑保留此标记，刷新不会把已撤销的结果重新应用。新增字段均在既有JSONB文档/快照内，沿用已有Agent等待表，无新增数据库表或迁移。旧快照未启用liveScene时继续原读取路径。

这批仍通过准备结果、浏览器合并和正式保存完成编辑，不等同于原站每个前端工具直接操作渲染器的全部协议。所有既有Agent回答、工具流程与输入组件继续复用。

### 同一轮工具结果的组合

一轮 Agent 的成功构建与后续编辑是同一份待应用结果。前端 `lib/studio/prepared.ts` 按工具步骤顺序组合全部成功 receipt，保留已归档 GLB 和构建同时准备的相机计划；每次编辑只将相对其 readStepId 基线的差异合入，后续编辑的同字段修改优先。失败工具和后续只读步骤不能抹掉成功产物。组合结果经既有三方合并、保存与 appliedRunIds 标记一起提交。

历史版本可能留下“已有 run 标记，但初始空场景仍没有 GLB”的不完整应用。该情况显示处理入口，显式恢复时仅对这一轮解除本地幂等拦截并沿用合并/保存；不自动重放全部历史任务、不覆盖用户已换入的模型。已有撤销标记仍阻止自动应用。

人物走位现在保存在 `StudioDocument.actorTracks`，与现有相机 `paths`、剪辑 `shots` 共用项目 JSONB、版本与请求回执。选择人物/模型后可编辑排戏；选择相机可设置跟随目标、方向和景别；时间线负责多机位分割与替换。具体契约和限制见 [排戏与剪辑](studio-previs.md#editable-blocking-and-multicamera-editing)。
