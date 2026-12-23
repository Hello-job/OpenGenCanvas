# 开源品牌系统适配2.4

2026-11-12，基于用户要求，将Amir Mushich的独立社区项目
`amirmushichge/brand-system-skill` v0.2.0-alpha适配到现有包装技能。
修订固定为`30f6084ddf6adf4173cf882fce266015f8872c17`，不是前次三项Lovart广场技能的内部正文。

## 接入与权威来源

- 原始935行SKILL与4份配套文本已经下载；清单、哈希和许可见`docs/third-party/packaging-skills.json`。
- 主入口按条件读取新的`references/brand-system.md`，与原先视觉拆解、结构锁定和图组规划衔接。
- 品牌身份、产品结构、场景构图分别指定职责；图片通过现有`referenceNodeIds`实际入模，最多4图且受目录能力约束。
- 现有`media.go`将有序引用保存为`InputAssetIDs`和画布边顺序，再交给既有生成任务；本次未修改这些实现。
- 继续使用`save_creative_draft`与会话产物修订保存品牌约定、真实基准及下一步，未新增全局Brand Kit功能。
- 保留2.3的按缺项提问，设计委托内的决定直接记录；不额外默认生成品牌板或强制多轮确认。
- 字体方案、Logo与图片排字区分；局部细节修改与否定旧方向分别处理，实际图片不可见时不宣布像素核对通过。

完整CC BY 4.0许可证进入运行包，改编文件保留作者、来源、许可链接和修改说明。

## 验证范围

仅验证原始文件哈希、技能格式、冻结包读取、原生选项合同及编译。没有新增后端执行协议、数据库字段或UI控件，
不重复此前数据库/画布集成验收。本次没有提交真实供应商付费生成，不宣称包装审美、Logo或字体精确度已通过视觉验收。

实际检查结果：

- 五份上游文件SHA256与清单一致；项目及运行包两份LICENSE逐字节等同上游。
- `quick_validate.py`通过；来源JSON的Oxfmt检查及改动差异检查通过。
- `go test ./internal/agent ./internal/agent/skills -run 'TestPackagingIntakeFrozenContract|TestQuestionOptionLimit|TestReviewedCatalogResolution|TestImportedPackageArchive' -count=1`通过。
- Go编译通过；包装入口仍为`eachlabs-packaging-design-generation`，目录总数仍为150，不新增重复入口。
- 确认没有运行中任务后，以原有配置更新8089服务，健康接口返回200；新运行使用2.4，历史运行保留冻结快照。
