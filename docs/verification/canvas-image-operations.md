# tamen 第二批：扩图、抠图与多结果

日期：2026-10-30。范围见 [节点接入核对](../tamen-node-integration.md)。本批实现两个图片工具、有序输出归档和所选结果保存；完整分层编辑/合成、音频单节点生成/音色与 3D 导演台尚未完成。没有调用真实付费生成。

## 实现与使用

- 后台启用支持操作的 Seedream Pro v4 后，图片工具栏开放扩图、抠图。模型由公开 `imageOperations` 能力筛选，接受时 Go 再次校验；普通图片数量不扩大。
- 扩图可调整比例、宽高、四角留白和原图位置，支持 Pointer Capture、方向键与 Shift 10px 步进。真实 frame 保存到节点、校验并冻结到任务；服务端准备透明参考图，生成后按目标尺寸恢复原图像素。不是仅改变普通 ratio。
- 抠图使用分解协议，全部结果归档后才成功，默认第一个透明前景。多前景缩略图只在选中节点出现；选择通过正式历史命令与 batch 保存，刷新和后续引用使用所选素材。
- Goose `00028_image_outputs.sql`、OpenAPI 与生成 TypeScript 同步。多输出角色/层名/层序/边界有稳定身份，URL 仅进入加密检查点；配额同时核算归档用量和剩余预留。旧单输出与旧 URL 检查点兼容。
- 原图保留，新结果与来源边同批保存。Worker 不修改节点，不覆盖较新草稿，不因结果轮询或重做重建删除节点或再次生成。

约束与配置来源、范围和消费模块见 [模型目录](../apimart-model-catalog.md)；UI 源码来源、许可和本地调整见 UI 组件记录。迁移须按项目正常迁移流程随服务更新应用，未对日常开发数据库执行破坏性清理。

## 静态与构建

- `pnpm format` 和本批文件 `git diff --check` 通过。
- 最新前端专项 lint、tsc、63 文件 / 314 项测试、生产构建通过。包含结果选择不被轮询覆盖、刷新/撤销/重做、只读禁止写入、抠图底图禁止选择、扩图几何与窄屏定位回归。
- `go test ./...`、`go vet ./...` 通过。Go 单元测试覆盖有序元数据、后续输出 URL 校验、元数据数量不匹配、源图定位、透明留白和 16 位/alpha 原像素保持。
- 最新全仓 `pnpm check` 完整通过：格式、lint、两应用类型检查、63 文件 / 314 项前端测试、5 项 runtime 测试和生产构建。一次中途复跑曾被并行修改的 runtime 类型导入 lint 阻断；并行工作修正后完整复跑通过，本批未改写 runtime 逻辑。

日志位于 `.runtime/image-operations-batch/`：`format-final.log`、`pnpm-check-current.log`、`web-lint.log`、`web-typecheck.log`、`web-test.log`、`web-build.log`。运行产物忽略，不作为源码提交。

## 真实 PostgreSQL、队列与模拟上游

`TestImageOperationsIntegration` 使用独立 PostgreSQL、正式登录/CSRF/HTTP handler、真实 GORM 保存和 River 任务；只有供应商 HTTP Transport 被替换。迁移后验证启动/健康就绪合同，最新与 `TestModelsIntegration` 一起带 `-race` 运行通过，数据库自动删除，日志为 `targeted-database.log`。

1. 旧 revision、失效 lease generation、请求操作与已保存节点不一致被拒绝；跨账户读取任务返回 404。成功任务与 River 作业同事务存在。
2. 抠图预留 17 张，清单确定后按实际输出收敛。模拟首个前景下载失败，只保留已归档底图；任务仍 saving，公开 outputs/result 为空。账户配额同时包含已归档素材和剩余预留。
3. 恢复归档后有序返回底图与两个前景，默认 result 为前景。已归档项不重复生成；相同 requestId/body 恢复同任务，修改输入返回 409。未知计费 POST 进入 uncertain，后续 Worker 不重发。
4. 所选前景正式保存并读取恢复。选择底图或非本任务素材被拒绝；非法结果与改名混合批次整体回滚，revision 和名称均不变。
5. 不透明前景被拒绝为 invalid_image_outputs，部分输出不公开，剩余配额释放。输出下载没有携带供应商 Authorization。
6. 扩图接受后另存新提示词与新 frame；任务继续使用原冻结位置，Worker 不覆盖较新节点输入。最终 1200×720，逐像素核对原 960×540 图在 (80,90) 的完整内容，留白包含生成背景。

完整 `python3 tests/integration/test-auth.py` 第二次运行中，图片操作、图片生成/画布保存、模型配置、Agent 媒体和 River 测试通过；`TestCreativeSkillsIntegration` 的 `oac-16000000000099` 执行返回 `agent_execution_failed`，因此完整数据库回归仍失败。没有修改技能执行模块来掩盖此失败。日志为 `database-final.log`。

## 正式路由浏览器验收

`agent-browser` 从正式登录进入 `/canvas/eab23551-1131-46c8-905f-aca0de73ccd0`。独立 Vite 3134 / API 18195 复用上述正式业务与独立数据库；未模拟保存响应、未添加鉴权绕过。测试结束关闭这两个临时服务并删除隔离数据库，未停止日常开发服务。

1. 源图为已归档 960×540 PNG，素材 `da6f1b09-bea6-49dd-a56f-781696dbc6c7`。抠图后原节点不变，新增结果节点和 reference-image 来源边，任务返回三张归档结果，默认第一前景。
2. 选择第二前景 `40526b12-8da3-44c8-995a-72c03f65df33` 后刷新，正式 GET 的 node.assetId、outputSelection 和授权 result 指向相同素材；再次轮询仍保留选择。
3. 扩图键盘移动原图、方向键调整边框和实际指针拖动后尺寸为 1258×728。非法宽度 0 显示错误并禁用生成，原图仍可见，无浏览器异常；修正后从窄屏提交，冻结 frame 为 `{width:1258,height:728,x:0,y:67}`。
4. 扩图任务 `7869026d-2e9e-41e7-98af-0f2e9cb3fa62` 成功归档为准确的 1258×728。最终三个节点、两条来源边，原图和抠图选择未被修改；刷新后素材与操作恢复。
5. 撤销扩图为两节点/一边，重做恢复三节点/两边，已有任务数量始终为 5（含 fixture 预置的三个任务）。打开工具再 Escape 取消后仍为 5，没有新生成。
6. 1280×632 桌面和 390×844 窄屏检查通过。发现工具栏隐藏时面板按导航右侧定位导致生成按钮出屏，已改为同时考虑面板宽度并新增回归测试；复测面板 x=12..378，生成按钮 x=289..321，命中区 32px。未使用实体触屏设备。
7. 浏览器 `errors` 无异常。fixture 未注册 Agent 画布桥读取接口，页面会显示“画布操作读取失败”；图片任务、素材和正式保存成功，不以伪响应隐藏此测试范围限制。

人工查看截图：`expand-desktop.png`、`expand-mobile.png`、`cutout-results.png`，位于同一运行目录。参考模型生成质量、真实分解质量和账户供应商权限仍需独立的真实付费验证；上述结果不代表真实供应商出图通过。
