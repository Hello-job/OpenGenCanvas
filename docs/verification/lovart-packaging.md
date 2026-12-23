# Lovart包装研究与技能2.3

2026-11-12，使用用户指定的 craft-anything Deep 模式调查公开已发布前端，并通过真实Chrome页面核对技能。

## 官方页面观察

| 技能 | 页面 | 已公开的方法 |
| --- | --- | --- |
| 专业包装设计 / Gabriel Mbanefo | https://www.lovart.ai/skills/2qas1ly0e39c | 简报、视觉DNA、概念、多角度、系列、场景与演示板 |
| 包装表面处理探索工具 / Maria Mittsenko | https://www.lovart.ai/skills/2qhx2a60em80 | 基材、表面处理的方向比较与理由；制造验证边界 |
| 包装九宫格方向板 / 尹飞 | https://www.lovart.ai/skills/2pv4f0rcdh4w | 情绪、渠道、结构、材料、交互、视角、光影与信息系统 |

页面详情和更多菜单已实际打开；更多菜单仅出现分享。没有点击试用、创建技能或提交生成。
截图在忽略的 `output/lovart-packaging/`。没有把账户身份、Cookie或凭据加入调查笔记。

## Deep分析与边界

分析本次页面已加载的93个公开JS脚本，共6,530,639字节；下载及哈希清单在忽略的
`.runtime/lovart-public/`，持久调查位于 `.runtime/lovart-packaging.cany`。
Craft Anything 0.3.0 `js_app_map` 建立静态图（模块摘要取前10项，图扫描覆盖93个输入）。
针对详情组件运行 `js_sources_restore`，恢复一个文件，未执行目标代码：

- 文件：`2bl71dy2e7j-3.js`
- 原始SHA256：`920c1267930ebb3218e1537bf380b9b10091b33a3f8d2f9f5a1eb4fd4deed2a0`
- 证据：`ev_79149d693e18a4a6549dad575c951174fd17b706ce374cfc1f521f0caaae896f`
- 恢复后文件约160–166行：详情分享地址为 `/skills/${itemId}`，文件操作传入 `canViewSkillFiles: false`。

可确认当前公共详情未提供技能文件查看入口；未取得完整SKILL.md、附属资料或服务端内部生成提示词。
这不是对整个Lovart后端的穷尽分析，不把“未取得”写成“没有提示词”。公开方法和案例可供设计研究，
本项目 `visual-system.md` 中的提示词为自行整理，不能标为Lovart原版。

## 本地改动与验收范围

2.3取消固定风格优先的问卷：已给描述/指定参考直接消费，设计委托内自行决定，关键缺失项才问。
参考图分析落到色彩面积、字体角色与层级、标签、结构、材料和摄影。结构从参考可判断时不再重复问；
基准符合已确认方案且已授权继续时不强制另开确认卡。保留无视觉核对、结构偏差等真实待确认情况。

新增风格方向板与品牌视觉板两个原生图型，仍受N与媒体预算约束，仅调用已有生成接口。
验证使用技能格式校验及冻结包/原生问题契约测试；不借模拟模型测试宣称审美改善或真实供应商出图质量。
本次不改数据库、权限、队列和画布保存实现，不重复其集成测试。

实际结果：`quick_validate.py`通过；Oxfmt两份JSON检查通过；
`go test ./internal/agent -run 'TestPackagingIntakeFrozenContract|TestQuestionOptionLimit' -count=1`通过，
检查真实嵌入/解码的资料、12项图型以及原生问题校验；服务端编译通过。
确认没有运行中的任务后，以原有进程环境更新8089服务，`/api/v1/system/status`返回200。
新接受的运行使用2.3，历史运行仍保留各自冻结快照。
