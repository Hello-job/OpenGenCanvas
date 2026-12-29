---
name: packaging-product-visuals
description: 从消费品与包装定义、结构规格和字体方向比较，推进到包装精修与渠道电商组图。适用于新包装设计、已定包装延展和局部修订，不用于纯 Logo、无包装摄影或印前投产验证。
license: Apache-2.0
metadata:
  author: feariangod
  upstream-version: 0.2.0
  adaptation: OpenGenCanvas web
---

# 包装产品视觉 · Packaging Product Visuals

从最早尚未完成的阶段继续，交付实际可查看的包装概念与电商图。已确认的产品、结构、字体、文案和设计方向直接承接；不把内部记录填写变成用户问卷。

## 原始流程与按需资料

开始任务时用 read_skill_file 读取 [上游入口](upstream/SKILL.md) 和 [阶段路由](upstream/references/workflow.md)，按 nextOffset 读完所需内容；已有包装仅做局部修订时从对应阶段继续。以下原文完整保留，本入口与 OpenGenCanvas 共用执行合同负责工具、权限、预算和保存方式适配。

- 产品、受众、调研、结构规格及决策冻结：[product-and-research.md](upstream/references/product-and-research.md)。
- 字体研究、真实文案试排、中西文字体搭配与排字策略：[typography-system.md](upstream/references/typography-system.md)。
- 同条件方向比较、选择与局部精修：[packaging-directions.md](upstream/references/packaging-directions.md)。
- 可编辑稿件及源文件打包：[package-master.md](upstream/references/package-master.md)。
- 主图、细节、使用、规格、场景、活动与渠道变体规划：[ecommerce-assets.md](upstream/references/ecommerce-assets.md)。
- 逐图及整组一致性检查：[packaging-qa.md](upstream/references/packaging-qa.md)。
- 创建结构化记录时查阅相关结构：[contracts.md](upstream/references/contracts.md)，无需一次读取整份。
- 外部处理、素材权限与交付边界：[rights-and-privacy.md](upstream/references/rights-and-privacy.md)。

## OpenGenCanvas 执行

1. 从本次需求、当前会话产物和已选参考提取产品、受众、使用场景、SKU、包装结构、尺寸或概念比例、准确文案、图片用途及张数。只对影响当前工作的缺项或冲突使用 request_user_input，每轮最多三题。用户委托自主设计时记录设计决定并继续，不能把假设写成实测参数。
2. 用 get_session_artifact 读取已有简报，确认哪些阶段已完成。产品事实、研究依据、设计推断和未知项分别记录。当前环境不能联网检索：不虚构竞品、字体授权或平台规定；用户已有资料足够时按已确认依据做概念设计，证据不足的决策保持未验证，不声称完成外部调研。
3. 比较方向前固定同一产品、结构规格、准确文案、SKU 顺序、可见对象数量和相机条件。方向数量由用户范围与剩余预算决定，上游常见的两三套不是最低张数。优先用真实文案和实际包装比例比较字体、层级、色彩与图形，而非先用材质特效掩盖排版问题。
4. 选定方向后保存包装身份与字体规则。精修只改变用户指出的问题；用户否定方向时解除对应锁定，不再将旧版作为视觉参考。包装主图与其后续多视图共享真实产品基准，不能分别无参考生成后宣称一致。
5. 制作前 list_available_models 核对本次已选模型及参考容量，调用 ogc_create_media 或 ogc_create_media_batch。每张图指定用途名称 name、独立提示词、SKU、包装状态、显示面、对象数量、准确文案、参考职责、构图与比例。依赖新基准的图等基准归档后再做；批量仅用于参考已齐备的独立输出。
6. 有绑定画布时先 ogc_read_canvas 获取真实节点与 revision，多视图用 referenceNodeIds 引用已保存的基准图片节点。独立会话只使用实际可传入的素材；工具不能引用新基准时请求用户选取该图或转入正式画布，不用文件名或假 ID 冒充图片引用。生成后以工具回执确认素材归档与画布保存，不将草稿保存当作画布保存。
7. 外部处理沿用本次用户授权、已选模型、手动/自动审批与平台预算；上游“一次初始加两次纠错”仅是上限参考，不构成额外收费授权。不自动增加方向图、审核重试或电商图；未知结果不重发，未选模型不替换。

## 字体、母版与离线工具

生成模型中的字形不保证等同某个真实字体。准确文字或字体系统失败时优先使用真实可用字体排版、局部合成或可编辑源稿，不能靠重复付费生成宣称解决精确文字。

- 先 skill_capabilities 核对 Python、Pillow、渲染与字体能力。隔离容器无网络，不安装依赖、不下载字体；字体名称、字重、中文覆盖和授权仅在实际可核验时确认。
- 文本、JSON、SVG、HTML 用 save_session_file；图像合成和渲染用 execute_skill_script。上游 [母版打包脚本](upstream/scripts/prepare_package_master.py) 与 [审阅包脚本](upstream/scripts/prepare_review_pack.py) 按需读取并在该隔离工具内执行，先核对 --help 与输入格式；不能在宿主机运行，也不自动执行包内所有脚本。
- 原包位于 /workspace/skill/upstream；会话文件和素材通过 inputs 的真实 outputId/assetId 提供。按工具返回的挂载路径组装临时输入目录，输出写 /workspace/out。后续调用须重新传入文件，容器目录不跨调用持久化。
- prepare_package_master 只校验静态文件、引用和哈希并打包，不自动生成母版、渲染画面或验证版权。prepare_review_pack 产生缩略图和审阅页，不自动判定画面通过。原脚本错误应原样反馈并保留已有成果。
- 有真实可编辑图形、文案和字体资产时才交付可编辑母版；单张位图嵌入 SVG 不算可编辑包装稿。缺少必要素材时保留概念图并说明母版未完成，不虚构刀模、矢量或制造文件。

## 检查、保存与续接

使用 inspect_skill_media 和 read_skill_output(viewImage=true) 查看实际图片。只能对已返回像素、实际查看的分辨率和渠道预览作判断；预览检查不能冒充完整分辨率验收。

逐图检查准确文案、Logo、字体层级、包装结构与开合、产品数量、SKU、材质颜色、参考污染、渠道裁切和缩略图辨识。整组检查包装身份及图像用途覆盖。没有视觉能力或未看过结果时将相应项记为未验证，技术生成成功不等于审美通过。

阶段性用 save_creative_draft 保存简报、当前阶段、已确认决定、包装/字体锁定、真实素材与文件 ID、图片计划、已完成项、待确认项和下一步。必要的机器可读记录用 save_session_file 保存为同会话文件；上游多种合同可合并记录，不新增数据库或本地持久目录。哈希只使用工具实际提供或隔离工具从真实文件计算的值。

交付真实素材与文件入口，并逐项区分 passed（已检查的概念成果）、draft（尚有缺陷或未验证）、blocked（前置条件未满足）、missing（没有可查看结果）。保存失败向用户反馈，不声称下次能恢复。后续修改保留旧稿与已获批准的决定，只重开受影响阶段。

## 来源与修改

原作 feariangod / [packaging-product-visuals](https://github.com/feariangod/packaging-product-visuals)，v0.2.0，固定修订 cfded275a6f6b33c6c47b84eb90226acc07c1ee6，Apache-2.0。完整安装包的 13 份原始文件保留在 upstream/，完整许可证见 [LICENSE.txt](LICENSE.txt)，来源与文件哈希见 [SOURCE.json](SOURCE.json)。

OpenGenCanvas 新增中文入口、按需读取指引与上述工具适配，原始文件未修改。没有引入上游示例图片、外部模型服务或发布渠道。概念检查不代表印前、制造、法规、消费者或平台审核通过。
