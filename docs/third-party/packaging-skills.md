# 包装设计技能来源与改造

2026-11-11：在现有“包装设计”技能中融合两个更完整的上游来源，保留公开ID
`eachlabs-packaging-design-generation`，不新增重复技能或替换其它技能。

| 来源 | 固定修订 | 许可证 | 采用内容 |
| --- | --- | --- | --- |
| [packaging-product-visuals](https://github.com/feariangod/packaging-product-visuals) | `cfded275a6f6b33c6c47b84eb90226acc07c1ee6` | Apache-2.0 | 产品与包装定义、结构规格比选、设计方向、身份保持、逐图规划与检查 |
| [brand-packaging](https://github.com/arnabbagxd/Brand-building-skills/tree/main/skills/brand-packaging) | `4a0a8b5b7a0f64bf0fc551978a18a591670a5223` | MIT | 包装类型、开合、材质工艺、各面信息层级和开箱流程 |

原始技能完整下载在 `docs/research/packaging-skills/`，第一份13个文件（含9份参考与2个Python脚本），
第二份1个文件。原始文件不作为运行指令执行。固定文件哈希见 [来源清单](packaging-skills.json)，
许可证保留在 `docs/licenses/packaging-product-visuals.txt` 与 `docs/licenses/brand-packaging.txt`。
Eachlabs旧版的类别与提示词仍保留在运行包 `references/creative-guide.md`。

## 可选择的输入

运行包 `apps/server/internal/agent/skills/包装设计/` 包含主指令与按需读取的创作参考。
`references/intake-options.json` 为原生 `request_user_input` 问题数据：

- 包装类型单选：折叠纸盒、礼盒/硬盒、手提袋、自立袋/软包装、瓶装、罐装、软管、纸套/包裹纸；允许自定义。
- 生成数量单选：1、2、3、4、6、8、12张预设；生成时只呈现本轮剩余预算内选项，自定义也受预算约束。
- 图片用途多选：正面主图、45°立体图、背面信息图、侧面视图、开箱结构图、材质工艺细节、系列SKU图、
  尺寸规格图、使用场景图、电商卖点图；允许自定义。

发送包装需求后，技能在缺少信息时通过已有持久化提问卡让用户选择。已在需求或会话中明确的字段直接沿用，
不强制重复问卷。选择器只负责选技能，不自动发起推理或计费生成。

提问工具选项上限从5扩到12，服务端schema、校验与OpenAPI同步；每轮仍最多3题。
沿用现有Beautiful UI ApprovalCard、Beui Popover及回答接口，不新增UI组件、常驻说明或依赖。
答案使用既有请求ID、revision、归属校验、事务与River恢复机制；技能资料仍随运行冻结到加密快照。

## 数据流与生成边界

本轮技能/附属资料冻结→读取选项→原生提问→用户确认回答→保存包装简报与逐图计划→
`list_available_models`→单张 `ogc_create_media` 或独立图组 `ogc_create_media_batch`→
原有Go/River生成→素材归档→正式画布保存。

每张图的用途、显示面、SKU、对象数、身份、文案和提示词分别规划。总图项数等于用户所选数量；
方向比较与后续精修同样计入实际预算，不自动追加试图、备选图或失败重生成。
用途多于张数时须先调整；预算不足不静默截断或擅自放宽平台配置。

保留上游完整工作流程的方法，按本项目真实工具重写执行。没有移植原包Python脚本、任意文件系统/网络、
矢量母版、字体合成或印刷刀模工具；没有可用检索时不虚构竞品/字体研究，也不阻断已有确认资料支持的概念制作。
不会使用上游默认纠错次数自动收费。生产、法规、平台合规与精确像素一致性不作无依据承诺。

无需迁移或新增密钥，重新编译Go并重启服务后新运行生效，已接受的运行继续使用其原冻结内容。
验证范围与实际结果见 [验收记录](../verification/packaging-skills.md)。

## 结构一致性与节点命名（2.1）

运行包新增`references/package-identity.md`。硬盒尚未确定结构时，内置天地盖、抽屉盒、翻盖盒单选；
固定开合机构、长宽高或概念比例、盖盒关系、内托槽位与产品数量。
同一包装的多视图先采用用户确认的定稿参考；从零设计则从总张数中先生成一张基准并确认，
其余图使用同一真实基准节点作为参考，不再独立文生图。系列图不能擅自改变实体尺寸或创造SKU。
每个图项将用途名称传入现有媒体工具的`name`并保存到正式节点。

这些约束不等于模型已达到工程级一致性；本轮未使用真实供应商验证包装视觉质量。
相关代码、数据库及浏览器结果见[结构与排列验收](../verification/packaging-consistency.md)。

## 新产品先选风格（2.2，2026-11-12）

`intake-options.json`新增独立`styleQuestion`，9类通用方向与自定义输入，适用于食品、香水、数码、玩具等不同产品。
技能要求新产品在风格未明确时先展示原生选择卡；已指定风格/参考或明确延续当前产品时直接采用依据。
其它画布项目的风格不自动继承，不能把“高级/大牌”解释为固定国风、竖排烫金或石台。
新参考`visual-directions.md`说明选项如何落实到造型、字体、标签、配色、材质与摄影，并进入简报和逐图提示词。
单张与批量的每项都应传name；Go对遗漏名称的旧调用按该项用途兜底，不再直接写“图片节点”。

真实问题、修复范围与验收见[产品风格与批量命名](../verification/packaging-style-intake.md)。

## 条件式追问与视觉系统（2.3，2026-11-12）

2.3替代2.2的“新产品先展示风格卡”顺序：先从本次描述、指定参考与当前产品草稿提取决定，
只有缺失、冲突且无法可靠判断的项才提问；用户授权设计时记录设计决定，描述已清楚时直接继续。
现有手动生成批准与数量预算保持不变。目录介绍、占位符和旧参考的措辞同步调整。

新增 `visual-system.md`：参考图职责、八个视觉DNA维度、材料/表面处理比较，以及包装、方向板和品牌板的
自编提示词骨架。图片用途新增“风格方向板”“品牌视觉板”，共12项，仍用原生问题控件；只有选定才制作并计入N。

研究的公开页面：

- [专业包装设计 / Gabriel Mbanefo](https://www.lovart.ai/skills/2qas1ly0e39c)
- [包装表面处理探索工具 / Maria Mittsenko](https://www.lovart.ai/skills/2qhx2a60em80)
- [包装九宫格方向板 / 尹飞](https://www.lovart.ai/skills/2pv4f0rcdh4w)

以上是公开介绍和案例研究，不是技能包源码导入。Deep静态分析发现当前公共详情组件传入
`canViewSkillFiles:false`；未取得这些技能的完整原始提示词，未调用付费试用或私有技能文件接口。
本项目新增内容自行撰写，不复制案例图片或声称支持上游可编辑HTML/3D交付。
证据、范围与验证见[Lovart包装研究](../verification/lovart-packaging.md)。

## 完整开源品牌系统适配（2.4，2026-11-12）

来源：**Lovart Brand System Skill / Brand System Builder**，Amir Mushich，v0.2.0-alpha，
[固定修订](https://github.com/amirmushichge/brand-system-skill/tree/30f6084ddf6adf4173cf882fce266015f8872c17)
`30f6084ddf6adf4173cf882fce266015f8872c17`，许可[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/)。
这是独立社区项目，与上节三项仅公开介绍的技能不同，本次取得完整935行SKILL.md。

原文、README、BENCHMARK、CITATION及LICENSE共5份文本下载到
`docs/research/packaging-skills/brand-system-skill/`（研究目录忽略），哈希追加到`packaging-skills.json`。
完整许可证保存在`docs/licenses/brand-system-skill.txt`，也嵌入包装技能的
`references/brand-system-license.txt`。没有下载案例图片、执行上游脚本或接入Lovart账号/API。

新增的运行参考 `references/brand-system.md` 根据上游改编，文件中明确署名、许可证、固定来源与修改说明：

- 参考拆解→品牌约定→产品基准→Brand Lock→受控延展→一致性诊断，按实际需求从已有阶段继续。
- 明确品牌、包装和场景的权威来源，将真实图片节点传入已有生成工具，并匹配模型输入数量。
- 品牌约定和引用保存在当前会话既有草稿，不新增全局Brand Kit配置或第二套画布存储。
- 保留局部修改/否定旧方向后重新设计的区分，不让已否定风格继续污染新图。

本项目适配移除原版固定十项问卷、四道额外确认、逐次文字审批、Google Fonts专属限制和默认全品牌阶段；
沿用用户已确认输入、既有手动/自动生成权限、预算与持久化。概念图、品牌板、规范图等按用户选定范围制作，
不自动新增收费的Brand Kit或广告。包装技能稳定ID和选择器入口不变，不另添重复技能。

当前是包装技能中的品牌系统方法适配；未实现跨项目Brand Kit管理、可编辑矢量Logo、字体嵌入、确定性排字或生产文件。
验证见[开源品牌系统适配](../verification/brand-system-skill.md)。
