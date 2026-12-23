# tamen 接入第一批：契约核对与图片增强

日期：2026-10-30。范围与剩余批次见 [接口与契约核对](../tamen-node-integration.md)。本批交付增强、单参考图能力筛选、Seedream Pro 比例合同修正；扩图、抠图、分层、音频生成/音色与 3D 导演台没有标记完成。

## 实现

- `image.enhance` 在正式工具注册中延迟加载，复用现有图片下方面板、模型/参数、错误与退出逻辑。补充要求可为空，增强要求写入新结果节点提示词；源节点提示词和素材保持原值。
- 提交复用既有 `createImageToolOperation`、`image-tasks`、PostgreSQL/River 与串行 batch 保存；不添加浏览器生成代理、供应商 URL 或另一份画布文档。
- 模型必须已发布、可执行，并接受恰好一张参考图；纯文生图、需要多图、依赖视频、禁用或能力缺失的模型不会作为该工具候选。操作接受前再次核对，失败不插入空结果节点。
- 图片工具栏限制为视口宽度减 24px，可横向滚动；保留键盘焦点、原生触屏滚动和 32px 命中区域。增强要求为 14px，聚焦 outline-style 为 none。
- Seedream Pro 移除不受官方文档支持的 `9:21` 并提升模板修订。已存草稿保留参数，通过既有 revision 冲突处理；旧任务快照不被改写。

## 静态、测试与构建

- `pnpm format`、`git diff --check` 通过。
- 最后一次 `pnpm check` 完整通过：61 个前端测试文件、309 项前端测试；5 项 agent-runtime 测试；类型、lint、生产构建通过。首次完整检查被并行新增的 Agent 组件测试缺少 ResizeObserver 阻断；该测试在并行工作修正后复跑通过，本批没有修改该文件。
- `go test ./...`、`go vet ./...` 通过。
- `python3 tests/integration/test-auth.py` 通过，使用真实隔离 PostgreSQL、Go race detector 与 River。新增 Seedream Pro 合同测试验证：旧 revision 拒绝、合法参数接受、不支持比例拒绝、管理员不能扩大合同、拒绝写入不改变已保存配置版本/覆盖值。
- 图片/保存相邻专项：13 文件、77 项通过。新增增强提示词和单参考图能力测试；生成 operation 验证原图对象不变、引用源素材、能力不匹配时不保存/不发任务。既有测试继续覆盖未知响应同请求恢复、保存失败、确定拒绝、删除/替换源、丢失编辑资格、重复提交及撤销/重做。

日志保存在 `.runtime/tamen-integration-audit/`：`pnpm-check-final.log`、`database-tests.log`、`canvas-tests.log`。运行产物不提交。

## 正式路由与完整数据流

使用 `agent-browser` 和本地独立 Vite/API；浏览器从正式登录页进入 `/canvas/5d2eb806-4f8d-41a7-81df-596a0edf8fd8`。复用现有 TestImageGenerationIntegration 测试服务器，只有供应商 HTTP transport 被模拟；账户、CSRF、画布保存、素材、PostgreSQL 与 River 都是真实实现。没有 mock 保存响应或新增鉴权绕过。

1. 登录测试用户，从添加节点菜单创建图片，正式提交初始生成。完成后原素材为 `79923f06-d9fc-4578-9e13-8080d216830a`，节点提示词 `gradient landscape`。
2. 从原图工具栏打开增强，输入 `保留皮肤纹理` 后提交。新任务 succeeded，inputAssetIds 仅包含原素材；原节点提示词/素材不变，新增独立结果及一条 reference-image 来源连线。
3. 撤销后正式 GET 返回 1 节点、0 连线；历史任务与素材仍保留，没有迟到结果重建节点。打开/关闭工具、Escape 取消和调整视口没有新增任务。
4. 再次显式提交 `保留构图，提高细节`。结果素材为 `7c21ea11-f350-4557-b16e-18f46937c190`；正式 GET 显示两个节点、一个来源边。再次撤销为 1/0，重做为 2/1，任务数量始终为 3（原图 + 两次显式增强），重做不重发生成。
5. 刷新后 revision=16，两个节点的原素材 ID 与提示词恢复，一条来源边恢复；两张图片均实际加载为 640×360，任务数量仍为 3。
6. 390×844：面板与工具栏实测宽 366px，约位于 x=11..377，document.scrollWidth=390。可聚焦增强要求，字号 14px、outline-style=none；Escape 关闭。触屏支持由 Pointer/原生滚动实现，未用实体触屏设备验证。
7. 桌面截图已人工检查，原图上方保留工具栏，下方显示输入和模型/参数/生成；没有全屏模态遮罩。截图为 `.runtime/tamen-integration-audit/enhance-desktop.png` 和 `enhance-mobile.png`。

测试服务器没有注册 Agent 画布操作读取接口，因此画布 Agent 桥显示“画布操作读取失败”；增强相关 API、保存、任务和素材读取均成功。本批未改动 Agent 读取或用模拟响应掩盖该测试服务器范围差异。

## 验证界限

浏览器和数据库/队列验证使用模拟供应商。没有调用真实付费出图，不据此声称真实模型提升了清晰度或严格保持构图；本功能按参考项目实现为提示词驱动的参考图增强，不是专用超分算法。音频仍按单节点规划，后续协议、生成与音色管理尚未上线。
