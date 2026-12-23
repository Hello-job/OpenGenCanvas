# 白模运镜预演

## 范围与入口

3D-BOX 的产品内 Agent 默认以白模表达尺度、遮挡、主体位置和运镜；精细模型不是预演的验收目标。用户指定的风格和已有场景优先。现有右侧 Agent、相机预览、时间线、路径编辑和 MP4/WebM 导出继续使用，不另建聊天入口，不需要 MCP 登录或第三方建模账户。

产品技能位于 `apps/server/internal/agent/studio-skills/whitebox-previs/SKILL.md`，通过 Go embed 编入服务。新任务接受时将技能正文冻结到加密执行快照的 `studio.previsInstructions`；预算检查和执行消费同一份正文。旧任务缺少该字段时保留旧指令，不随部署自动取得新技能。当前是导演台专用内置技能，不出现在普通创作技能选择器，没有新增管理配置或数据库表。

## 实现方案

1. Agent 读取最新场景，规划镜头目的、主体、空间层次、画幅和时长。
2. 新建白模时调用 `studio_build_scene`，以低细节 Three.js 几何表达主体和环境；同时提交 `cameraPlanJson`。相机保存在文档，不在 GLB 里重复烘焙。
3. 调整镜头时调用 `studio_edit_scene` 的 `cameraPlanJson`，可以与 `operationsJson` 合用；`documentJson` 与二者互斥。
4. Go 的 `studio.PrepareCameraPlan` 确定性生成已有 `entities/paths/shots`，保留稳定 ID。推拉/横移/升降生成直线路径，环绕最多每 5 度一个控制点，缓动和按弧长采样沿用现有播放器。
5. 工具只准备结果。白模构建与镜头文档一起返回时，浏览器先三方合并镜头，再替换基础 GLB/source，通过既有串行保存提交。原有 `readStepId`、并发编辑保留、项目归属、版本检查和幂等回执继续生效。
6. 用户在相机视图播放/拖动时间线检查画面，使用现有 30 fps 视频导出制作参考。此批未增加自动调用视频供应商或自动导出操作。

## 工具合同

`cameraPlanJson` 最多 20000 字节，包含 `shots` 数组（1–16 项）。新任务顶层必需 `framing`（follow/look-at/free）；绑定主体必需 `subjectId` 与 `subjectMotion`（animated/static）。每项必需 `id/cameraId/name/motion/position/lookAt/start/duration`；可选 `distance/angle/endPosition/targetId/tracking/fov/easing`。详细参数与示例见产品 SKILL.md，Go 结构为 `studio.CameraPlan` / `studio.PrevisShot`。这些是 Agent 内部工具参数，不是新增公共 HTTP API；项目文档仍使用原 OpenAPI 合同。

| motion | 参数与行为 |
| --- | --- |
| hold | 固定机位并朝向 lookAt |
| dolly | 有符号 distance；正数推进，负数拉远 |
| truck | 有符号 distance；沿初始画面右向横移，持续朝向 lookAt |
| crane | 有符号 distance；沿世界 Y 轴升降 |
| orbit | 有符号 angle，绕 lookAt 的世界 Y 轴保持半径和高度 |
| follow | tracking=follow 时以目标局部米制偏移跟拍，endPosition 可省略；缺省 tracking 时保持世界轨道 + 注视目标的旧行为 |

新机位默认垂直 FOV 45°，easing 默认 ease-in-out；米、秒、Y 向上。路径 ID 为 `previs-path/<id>`，切镜 ID 为 `previs-shot/<id>`，同 ID 更新。已有机位不能通过计划静默改变所有镜头的 FOV；不同镜头需要不同焦距时使用不同相机。仅支持根级文档相机；跟随目标支持文档 entities 或生成 GLB 中真实存在的 base/<studioId>；未解析目标在播放器明确报错，不回退成成功的固定运镜。

拒绝非有限数值、超限文档、非法模式参数、越过焦点的推进、退化观察方向、重叠切镜及同机位重叠路径。报错带镜头索引和原因，原文档不变。新空场景按镜头计划确定时长；已有场景只延长不自动截短，以保留旧动画。

## 验收与限制

- Go 轨迹验证：方向、半径、高度、终点、稳定 ID 更新、失败无部分变更。
- 真实 PostgreSQL：`TestStudioLiveReadContinuation/roundtrip` 覆盖正式工具回执、读取基线、提案不直接写项目、正式保存、归属、幂等及旧版本拒绝；不请求真实模型。
- 前端合并验证：同一结果内 GLB 与镜头均应用，用户在途机位字段保留。
- 几何轨迹校验不等同于视觉验收。当前没有自动渲染接触表、网格避障、遮挡评分或自动纠正构图。follow 为轨道注视，不是避障追踪或自动恒距追踪。技能不声称已经看过实际画面。
- 现有视频导出可用不代表本次已对真实供应商付费生成验收；白模参考的遵循程度取决于下游视频模型。

## 研究来源

本实现的产品技能与轨迹编译器为 OpenGenCanvas 适配代码，没有原样导入第三方技能包、运行时或商业模型。参考已阅读的公开方法：

- [master-shot-camera-planning](https://github.com/snowfrost/skill-movie/blob/main/master-shot-camera-planning/SKILL.md)：先确定镜头所需信息，再安排主体与机位。
- [cinematic-audiovisual-language](https://github.com/snowfrost/skill-movie/blob/main/cinematic-audiovisual-language/SKILL.md)：空间连续性与场面调度。
- [cinematography](https://github.com/MRCalderon3D/everything-ai-filmmaking/blob/main/.claude/skills/cinematography/SKILL.md)：景别、镜头参数和运动动机。
- [threejs-animation](https://github.com/CloudAI-X/threejs-skills/blob/main/skills/threejs-animation/SKILL.md)：动画技术资料；实际版本继续使用仓库固定的 Three r184。

## 本次验证记录（2026-11-03）

通过：轨迹与技能合同的定向 Go 测试；临时独立 PostgreSQL 中的 `TestStudioLiveReadContinuation`（roundtrip/cancel/replaced_base）；前端 merge/motion 共 8 项测试；web `tsc --noEmit`；改动 TypeScript 文件的 Oxfmt/Oxlint。测试数据库已清理，未触发供应商请求。

未执行：全仓库 check、生产构建、真实模型生成、浏览器预演和视频导出验收。没有为本次修改重启正在使用的 API；部署/重启包含这些改动的 API 后，新任务取得内置技能。前端结果合并改动也需要部署，开发模式可由 Vite 热更新加载。构建容器协议未变，无需因此重建场景隔离镜像。


## 动态主体与第三人称跟拍（2026-11-03）

主体位移、转向、四肢运动继续存为 GLB AnimationClip；Agent 要求人物行走/跑步或车辆行驶时必须生成实际主体动画，不得以运镜替代。动画组前方约定为局部 +Z，时间单位秒。人物不是自动骨骼/动作库系统，源模型需要有真实关键帧。

公开 StudioCameraPath 新增可选 tracking（look-at/follow），缺省兼容原世界轨道。follow 下 points 和 lookAt 是目标局部朝向中的米制偏移，忽略目标 scale；播放器先采样 AnimationMixer、应用手动 overrides，再用目标 world position/quaternion 变换相机与注视点。暂停、倒拖、相机小预览和视频采样共用该逻辑，不使用累计帧位移。第三人称默认偏移 [0,2,-5]、注视偏移 [0,1,0]，均可编辑；不包含自动避障或第一人称模式。

相机属性可添加“跟拍”，选择“跟随目标”及“跟随方式”，调整注视和路径偏移。切换坐标模式按当前目标姿态转换路径点。跟拍轨道不画成错误的静态世界轨迹。目标被删除时保留绑定供修复并显示真实错误。设置沿用项目 JSONB、版本校验和三方合并，不增加第二份时间线或保存接口。

### 绑定目标后的构图保护

播放器先完成动画和手动覆盖的世界矩阵更新，再计算绑定主体的可见包围盒。旧 targetId 轨迹注视主体包围盒中心；follow 的显式注视偏移仍保留，但偏移落到主体外时回到可见主体中心。按项目画幅、相机有效 FOV（含 zoom）、roll、近裁面逐角检查，必要时沿原观察方向后退，保留约 15% 边界余量；已有足够远的构图不强行拉近。预览、拖动与导出采样共用确定性计算，不引入逐帧缓动造成的追踪延迟。该保护仅作用于显式 targetId，不能猜测没有绑定目标的“跟拍”镜头，也不等于自动避障。


## Agent 主体条件协议（2026-11-04）

新任务快照冻结 `cameraPolicy=subject-framing-v1`。用户仍用自然语言描述主体、运动、机位与时长，Agent 将其转为 cameraPlanJson 的 subjectId/subjectMotion/framing。follow 自动继承主体并写入 tracking=follow，镜头位置/注视点使用主体局部偏移；look-at 使用世界轨道并绑定注视目标；free 为有意不约束主体的镜头。镜头可显式覆盖 framing，例如追车中的空镜；free 不能同时声明跟拍。既有快照没有 cameraPolicy 时保持原参数协议，不篡改旧任务。

新协议的生成工具必须提交镜头计划。`ResolveCameraPlan` 统一展开默认绑定，`PrepareCameraPlan` 编译为文档路径。`ValidateCameraSubjects` 在新素材归档和成功回执之前解析真实导出 GLB：目标 studioId 必须唯一存在、不能是相机/灯光/无几何空组；subjectMotion=animated 要求主体或祖先上有 translation/rotation 动画轨道，不能以只有子对象运动的静态包装组作为移动目标。旧场景改镜头从当前项目私有资产读取 GLB，继续校验 user/project 归属。检查失败返回 diagnostic，Agent 可修正工具参数或 source 再构建；不将失败产物当作成功结果应用。计划及编译文档纳入构建幂等输入摘要。

自然语言示例：“红色赛车沿赛道加速，镜头在后方约 8 米、高 3 米跟随，始终看向车身；转弯保持跟拍，最后 4 秒缓慢移到侧后方，整个镜头 20 秒。”没有指定距离时 Agent 采用合理默认值，不要求用户填写内部 ID。

这是结构、绑定与动画轨道校验，配合播放器视锥构图保护。它不能证明任意描述都被模型正确理解，也不等于障碍物避让、完整电影构图或真实像素验收；有意出画需显式 free，局部特写应绑定相应局部主体。轨道存在并不证明每个关键帧都有非零位移。

## Editable blocking and multicamera editing

`StudioDocument.actorTracks` is optional for existing v1 documents. Each track binds one object root, with 2–128 ordered `{time,position,yaw}` keys in absolute scene seconds and parent-local metres/radians. Duplicate positions at distinct times create stops. `faceMovement` derives heading from a short symmetric route sample, including backward scrubbing. This track replaces root position/yaw after GLB mixers and before camera evaluation; skeletal clips remain intact. Built-in primitive actors provide a simple blocking gait, not motion capture or arbitrary action synthesis.

The inspector supports route drawing (using the existing camera drawing surface), numeric station/time editing, stop insertion and keyed orientation. Transforming a tracked actor records a key at the playhead. Tracks share the existing document undo, revisioned save, recovery and Agent three-way merge. Deleting a subject removes its blocking and bound camera paths. Duration edits rescale blocking keys. No second database document or SQL migration is introduced.

Camera paths accept optional `shotSize: full|medium|close`, `height: low|eye|high` and `followSpace: subject|world`. World follow retains the offset direction through subject turns. Explicit framing uses the subject's visible bounds, FOV and project aspect; medium/close intentionally frame the upper body. Fixed/rail cameras retain their path position and track by aim (optional framing adjusts FOV), while follow cameras move with the actor. This is geometric composition, not obstacle avoidance or semantic face detection. Cameras are evaluated independently of cuts, with path endpoint holds between intervals.

Cuts remain `shots`, now nonoverlapping. Timeline insert trims covered intervals, split preserves both halves, and selected-cut edits change the camera or in/out. Clicking a cut keeps timeline playback mode; video export uses cuts regardless of editor preview camera. GLB exports bake actor/camera transforms (and built-in gait); GLB has no standardized edit decision list, so final cuts are delivered as video or retained in the project document.

Agent camera plans may include `actorTracks`; each shot accepts the framing fields above. The build validator verifies real exported target IDs and treats nonconstant blocking keys as root-motion evidence. The edit tool accepts the same collection, including old documents where it is absent. Save validates actor targets through project-owned asset access and keeps existing owner/revision/idempotency checks.

Basic checks: `tests/integration/test-studio-choreography.py` creates and drops a disposable PostgreSQL database, verifies save/reload, idempotency, stale/foreign rejection and invalid-key/cut rejection. Frontend focused checks cover deterministic sampling, stops/turns, world-follow offsets, cut boundaries and concurrent edits. Actual provider generation remains separate from these checks.

### Basic verification, 2026-11-04

- TypeScript typecheck and targeted Oxlint passed; Go API compiled. No full suite/production frontend build repeated.
- 13 targeted frontend cases passed; after the local-cut conflict handling changed, one additional targeted conflict case passed (14 total).
- Real disposable PostgreSQL: blocking/cuts save and reload, same request replay, stale revision and foreign ownership rejection, invalid timing/overlap/missing actor rejection passed. Related camera plan/subject and Agent actor-patch checks passed.
- Real `/studio/909cd8c6-20f9-43f6-9f72-8aaa91302701` route: created a stand-in actor, added a stop, configured full/close chase cameras, split at 5s, assigned the second camera; playback positions and exact cut boundary checked. Full-shot samples remained within the frame. Drew a 15-key route through pointer input and confirmed it plus both cuts after refresh.
- GLB export: 130032 bytes with 14 baked transform channels. UI WebM export: VP9, 1280×720, 10 seconds, 583745 bytes, verified with ffprobe. No browser runtime errors.
- Local API enabled with existing database schema 44; this feature required no migration. No paid provider generation executed. Browser experiment project is isolated from the user's existing scenes.
