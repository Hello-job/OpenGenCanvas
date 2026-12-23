# 包装技能验收

2026-11-11。来源、固定修订、许可证和下载清单见
[包装技能来源与改造](../third-party/packaging-skills.md)。两份原始技能共14个文件已下载；
运行包保留原技能ID，包含主指令与8份附属资料，目录总数仍为150项。

## 变更范围

- 包装类型8项单选、生成数量单选、图片用途10项多选，均支持自定义。
- 数量预设为1、2、3、4、6、8、12；按本轮剩余媒体预算过滤，默认四次预算只展示1–4。
- 信息不足时通过现有原生提问卡收集；需求已明确的项直接沿用。
- 类型、数量、用途进入简报和逐图计划；调用现有模型目录、媒体生成、River、素材归档及画布保存。
- 提问工具、服务端校验和OpenAPI的选项上限同步扩到12；未新增生成接口、数据库结构、前端组件或依赖。

## 自动验证

以下定向检查通过：

```sh
go test ./internal/agent ./internal/agent/skills ./internal/httpapi/__test__ \
  -run 'Test(PackagingIntakeFrozenContract|QuestionOptionLimit|QuestionAndAnswerValidation|EachlabsReviewedPackages)$' \
  -count=1

go test ./internal/httpapi/__test__ \
  -run '^TestAgentMediaIntegration$/^packaging_selection_generation$' \
  -count=1 -timeout=3m -v
```

第二项使用独立PostgreSQL数据库、真实鉴权路由、Pi进程、River作业、素材落盘与正式画布保存；
仅推理和媒体上游响应由模拟服务提供。用例从冻结技能包读取选项，选择瓶装、2张、正面与45°图，
验证回答前不生成、越权回答404、无效选项400、重复回答/审批幂等、两项生成与素材引用保存。
最终结果为通过，子用例8.12秒，整个测试30.437秒；临时数据库在退出后删除。

主指令通过skill-creator格式校验；改动Go文件通过gofmt，JSON通过Oxfmt，
OpenAPI使用`pnpm contracts`生成类型；相关差异通过`git diff --check`。
固定golangci-lint 2.13.2检查agent、skills及HTTP集成测试包，按现有基线归一化比较后无新增问题，未扩大基线。
Go服务构建通过。

## 浏览器验证

在独立测试账户与正式画布路由中操作现有Agent界面：

1. 选择“包装设计”，显示更新后的技能说明。
2. 包装类型展示8个选项；数量展示预算允许的1–4张；图片用途展示10个多选项。
3. 选择瓶装、2张、正面主图与45°立体图；返回上一题后答案保留。
4. 提交回答，出现两张图片的原有审批；确认后两项模拟生成成功并保存。
5. 刷新页面，图片与保存状态仍在。

截图保存在本地忽略目录`output/packaging-skills/`：
`types.jpg`、`count.jpg`、`image-roles.jpg`、`completed.jpg`。
浏览器联调最初与自动化命令共用7分钟时限，人工操作完成后测试等待窗口超时；
随后关闭浏览器夹具并单独重跑上述定向自动化用例通过，没有将超时记录计为通过。

## 当前服务与边界

当前`localhost:3032`使用的`127.0.0.1:8089`服务已在确认无活动任务后重新构建并启动，
保持原运行配置；`/api/v1/system/status`返回ready。刷新页面后新运行读取新版技能，
既有运行仍使用原冻结快照。

本轮验证覆盖真实数据库/队列和浏览器链路，未调用真实供应商付费出图，
因此不声称验证了包装图质量、跨图像素一致性或印刷文件。没有执行无关全量回归或前端生产构建。
