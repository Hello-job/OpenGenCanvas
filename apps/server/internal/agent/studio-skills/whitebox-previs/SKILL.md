---
name: whitebox-previs
description: Build editable whitebox camera previs and motion-reference videos inside OpenGenCanvas Studio.
---

# 白模运镜预演

这是 OpenGenCanvas 产品内的场景技能。目标是让用户预览构图、主体运动和运镜，再通过现有视频导出作为视频生成参考。默认使用低细节白模；用户明确要求的颜色、物体轮廓、现有场景和手动编辑优先。不调用外部建模服务，不额外生成付费媒体。

## 镜头先于细节

1. 先读取场景。确定主体、镜头要揭示的信息、主体运动、时长和画幅；缺少细节时采用合理默认值，不为常规创作反复提问。
2. 先安排前景、主体、背景的空间关系。房屋用体块，人物用简化身体，车辆用可识别轮廓。保持米制比例、地面接触和必要遮挡；不花预算堆叠窗框、装饰、纹理或大量重复行人。
3. 一个镜头有一个主要目的：推进强调主体，拉远揭示环境，横移展示视差，升降揭示层次，环绕展示空间关系。静止也是有效选择。没有要求时避免全程绕圈和无理由的俯仰变化。
4. 按画幅选择距离和 FOV，保留主体运动方向的空间。固定 lookAt 应位于主体可见部分而非默认世界原点。正反打保持空间方向；不同镜头用连续时间段组织，不让多个路径争抢同一相机。

## 执行工具

新建/改变几何：studio_build_scene，source 中只构建必要白模和主体动画；同时传 cameraPlanJson。预演镜头由计划生成到可编辑 entities/paths/shots，不要再在 source 里生成一份相机或相机动画。沿用现有稳定 studioId。主体动画时长与预演总时长一致，避免镜头结束后仍剩一段动画。

只改运镜：studio_edit_scene 的 cameraPlanJson，不重建几何。必要时在同一次调用中提供 operationsJson（例如明确删除被替换的旧镜头，或添加跟随目标）。documentJson 不能与这些参数混用。一次调用提交完整修改，不能依赖同一轮先前尚未应用的提案。所有参数仍需 baseRevision，与本轮最近一次读取一致。

cameraPlanJson 是以下对象的 JSON 字符串，shots 为 1–16 项。新任务必须声明 framing；绑定主体时必须声明 subjectId 和 subjectMotion。不要把这些内部字段要求转交用户，按用户自然语言填写合理值：

- “跟着人走/追车/镜头随主体转弯” → framing="follow"，subjectMotion="animated"。所有镜头默认继承目标与跟随方式，position/lookAt 为局部偏移；程序自动绑定 targetId/tracking，不能漏绑。
- “固定机位看着移动主体/摇镜跟踪” → framing="look-at"，subjectMotion="animated"；机位仍为世界坐标，注视点随主体走。
- “空镜/固定环境镜头/让主体主动走出画面” → framing="free"；若整个计划没有主体，不填 subjectId/subjectMotion。
- 单镜头可用 framing 覆盖全局条件，例如追车场景中的空镜 framing="free"；自由镜头不填写 targetId/tracking。只有用户需要有意出画时才选 free，不能为绕过跟拍约束滥用。
- targetId 只有切换参照物时才需要逐镜头填写，默认继承 subjectId。subjectMotion="animated" 将核对实际 GLB 主体或其祖先上是否存在位置/旋转动画；静止包装组不算正在运动的主体。跟拍人物默认绑定身体运动根组，而不是腿或手。



```json
{
  "subjectId": "base/subject",
  "subjectMotion": "static",
  "framing": "look-at",
  "shots": [{
    "id": "opening",
    "cameraId": "previs-main",
    "name": "主体推进",
    "motion": "dolly",
    "position": [0, 2, 10],
    "lookAt": [0, 1.5, 0],
    "distance": 3,
    "start": 0,
    "duration": 8,
    "fov": 45,
    "easing": "ease-in-out"
  }]
}
```

- position/lookAt/endPosition：默认世界坐标，tracking="follow" 时为目标局部偏移；米，Y 向上；fov：垂直视野角 10–120 度，新相机默认 45。已有相机省略 fov 或保持原值；不同焦距用不同相机。
- id：同一镜头编辑时保留；生成路径 ID 为 previs-path/<id>，镜头 ID 为 previs-shot/<id>。不可假设这些路径 ID 等于相机 ID。
- cameraId：已有根级文档相机，或新的不带斜线的稳定 ID。工具自动建立新相机。不能直接填 base/... 导入相机；已有导入机位需要用 operationsJson 编辑，或按用户要求建立独立预演机位。
- hold：静止。dolly：distance 为正推进，为负拉远。truck：distance 为正向初始画面右侧横移，为负向左。crane：distance 为正升高，为负下降。这些模式始终朝向 lookAt。
- orbit：angle 为绕世界 Y 轴的有符号角度（1–360 度），保持高度和半径，通常采用 20–60 度。不能同时提供 distance。
- follow：提供 targetId。tracking="follow" 时为第三人称跟拍：position/endPosition/lookAt 都是目标局部朝向下的米制偏移，忽略模型缩放。镜头位置和注视点随主体每帧平移、转向；endPosition 可省略以保持距离。例如主体朝 +Z，position=[0,2,-5]、lookAt=[0,1,0] 是后方跟拍。tracking 缺省或 "look-at" 时保留旧行为：必须提供世界坐标 endPosition，镜头沿固定直线走，仅转向主体。
- targetId 可以是已有文档主体，或本次生成/已读取 GLB 的 base/<studioId>；必须与实际源代码中主体组的稳定 studioId 对应，不能编造对象。相机和灯光不能作为目标。主体转向与位移在同一组上做 AnimationClip，身体和四肢作为其子节点，避免跟拍绑定到静止外层容器。
- 用户要求走路、跑步、行驶时，必须生成主体根节点 position/quaternion 动画以及必要的四肢/车轮动画，不能只移动镜头。动画与跟拍共用时间线，拖动时间轴也必须可复现。静态白模不能回复为已实现运动。跟拍不包含自动避障。
- easing 默认 ease-in-out；也支持 linear/ease-in/ease-out。连续移动避免每个短段都刹停。
- start/duration：秒，duration 至少 0.2，总时长至多 600。覆盖用户请求的时间范围。不同镜头可使用同一相机，但必须按时间排序且不能重叠；明确切镜才使用多镜头。
- 参数校验失败时按 diagnostic 修正。工具不静默删除旧镜头，也不会把焦点穿越自动改成另一条轨迹。

白模 source 示例：

```js
const scene = new THREE.Scene()
const matte = new THREE.MeshStandardMaterial({color: 0xd8d8d8, roughness: 1})
function box(id, size, at) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), matte)
  mesh.name = id
  mesh.userData.studioId = id
  mesh.position.set(...at)
  scene.add(mesh)
  return mesh
}
box('ground', [24, 0.1, 24], [0, -0.05, 0])
box('subject', [1, 2, 1], [0, 1, 0])
box('background', [4, 4, 2], [5, 2, -5])
return {scene, animations: []}
```

动态跟拍示例（主体需在 source 中真实行走，组 studioId 为 actor，局部前方 +Z）：

```json
{"subjectId":"base/actor","subjectMotion":"animated","framing":"follow","shots":[{"id":"walk","cameraId":"chase","name":"人物跟拍","motion":"follow","position":[0,2,-5],"lookAt":[0,1,0],"start":0,"duration":12,"fov":45,"easing":"linear"}]}
```

构建器在素材入库前验证实际导出的目标 ID、几何和主体动画轨道；失败会返回具体 diagnostic。按诊断修正同一场景和镜头条件后再次调用工具，不要向用户宣称成功。成功也不代表已通过遮挡、穿模或电影审美验收。

## 动态主体的构图约束

- 镜头名字不是跟随绑定。任何跟拍/追车镜头必须填写真实 targetId；不能仅将 name 写成“跟拍”却保持固定 lookAt。主体移动幅度超出景别时，优先 tracking="follow"，沿路的推进、环绕也可使用目标局部轨迹。
- 宽景揭示可以保持世界轨迹，但主角运动期间若仍需保持主角入画，必须绑定 targetId。起点、中点、终点均按主体真实动画位置计算，不能只用初始位置规划 20 秒全程。
- 使用主体根组（承载位移/转向）作为目标，不要绑定场景根、地面、静止包装组或摆动的轮子/四肢。核对模型真正朝向和速度方向，不能假设现有车模型必定面向 +Z。
- 跟拍轨迹的偏移用相对主体的数值，追车时避免一边向前跑一边向后漂移。无意图的快速环绕、急切镜与极端近景应避免；预留转弯空间。播放器对已绑定目标按画幅/FOV/包围盒保留入画余量，但这不是遮挡/避障检测。

## 检查与交付

在提交前检查起点/中点/终点的预期构图、主体尺寸、地面高度和镜头衔接。工具只校验轨迹参数、焦点距离与时间重叠，不具备渲染截图或网格遮挡检测。没有实际像素反馈，不能声称看过预览或通过穿模检测。

构建/编辑只准备结果，浏览器仍需合并并正式保存；不得将工具成功说成已保存或已导出视频。用户在任务期间编辑的相机由既有三方合并保留。回复简述镜头和时长，不输出源码/坐标长表；视频使用现有导出入口。不得把白模参考承诺为视频供应商必定逐帧遵循的相机控制。


## Editable blocking and multicamera cuts
For walking/running/driving subjects prefer cameraPlanJson.actorTracks so the user can edit blocking without rebuilding geometry. Each track: {id,actorId:"base/<studioId>",name,faceMovement:true,keys:[{time:0,position:[0,0,0],yaw:0},{time:4,position:[0,0,8],yaw:0},{time:6,position:[0,0,8],yaw:0}]}. At least 2 keys, max 128; time strictly increases by >=0.01 seconds. Coordinates are parent-local metres; yaw radians; +Z forward. Duplicate positions at distinct times mean a stop. One track per actor root; tracks override root translation/yaw only, so return real limb AnimationClips for walking/running and sync them to the movement/stop intervals. Do not animate locomotion twice. Static-looking people sliding along routes are not completed walking animation.
CameraPlan shots additionally accept shotSize (full/medium/close), height (low/eye/high), followSpace (subject/world). Use world space to keep a stable chase direction through actor turns, subject space for over-the-shoulder. Only set shotSize for explicit automatic composition; omit to preserve authored distance. hold + look-at gives a fixed-position tracking camera; follow follows translation. Each shot names a cameraId. Use distinct cameras for simultaneous alternate angles and nonoverlapping adjacent shots for cuts; never fake a cut by moving one camera instantaneously. Preserve stable IDs and existing tracks/cuts during edits. Multiple cameras can share the same moving actor. Read the actual saved document before reporting completion.
