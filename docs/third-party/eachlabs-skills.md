# Eachlabs 创作技能适配

来源：[eachlabs/skills](https://github.com/eachlabs/skills)，固定修订
`7f1f4ff847078e6eb4dc8de9ee8252302571b953`，下载日期 2026-11-11。
上游 `README.md` 与 `package.json` 声明 MIT；该修订没有独立 LICENSE 文件，未补造版权声明。
适配包保留作者 eachlabs 和上游修订。逐包源文件 SHA-256、稳定 ID、运行目录和未接入原因见
[机器清单](eachlabs-skills.json)。

## 下载与运行范围

已下载全部 102 个上游技能及其附属资料，原始文件位于
`docs/research/eachlabs-skills/skills/`。该路径沿用仓库研究资料忽略规则，不嵌入运行时。
下载使用 skill-installer 的 GitHub 下载器与上述固定提交；未安装到用户全局 Codex 技能目录。

65 个可适配的技能注册到现有 `apps/server/internal/agent/skills/catalog.json`，运行目录使用中文名，
ID 使用 `eachlabs-` 命名空间；上游已带该前缀的 ID 不重复添加。既有 85 个技能保持不变，当前合计 150 个。
包括包装与平面设计、商品摄影、人物与角色、参考图编辑、社交与广告、空间效果图、文生视频和图生视频片段。

其余 37 个保留下载，暂不出现在创作目录：

- 通用 Agent 未开放的音频、音乐、三维资产和专用视频后期。
- 透明抠图、精确超分、深度估计、人脸驱动、确定性二维码与可编辑文档等专用输出。
- 已由通用技能和后台目录代替的 Eachlabs 网关、固定供应商型号与工作流管理。
- 要求关闭上游安全检查的专用路由。

项目音频节点、画布图片操作和导演台有各自的执行入口，但这些入口不自动成为普通技能的工具。
本次按通用 Agent 实际导出的 `toolDefinitions`、`mediaDefinitions`、`executionDefinitions` 适配，
没有扩大其工具权限或把其它入口的能力冒充为可执行技能。

## 本地改造

每个包包含中文 `SKILL.md` 和 `references/creative-guide.md`。正文定义适用任务、真实参考绑定、
模型选择、参数与保存；参考资料保留上游类别、提示词配方和创作示例，移除 API 请求、鉴权、轮询、
价格、`max/eco`、原平台 `session_id`、供应商模型路由和 SSE 协议资料。
参考中的格式、尺寸和时长只作为创作意图，实际执行以本轮目录的字段与输入限制为准。

- 读取：现有已认证技能目录、选择器和后台展示配置自动消费注册项；不增加前端入口或契约字段。
- 生成：先 `list_available_models`，再使用 `ogc_create_media(kind,prompt,modelId,parameters)`；
  独立多输出使用 `ogc_create_media_batch`，图片节点使用真实 `referenceNodeIds`。
- 修改与保存：本会话草稿沿用 `get_session_artifact` / `save_creative_draft`；生成版本另建输出，
  画布使用正式审批、租约、revision 与增量保存流程。
- 权限与错误：不直接请求 Eachlabs 或供应商；后台启用范围、用户所选模型、预算与执行权限继续由 Go 校验。
  失败或未知结果不自动重新生成；归档、草稿与画布保存分别核对。
- 特殊边界：印刷设计交付视觉样稿；图像编辑是参考图重生成；视频交付真实模型时长内的片段。
  不宣称刀模、矢量、透明通道、像素锁定、完整剪辑、口型同步或 Live2D 等未接入结果。

## 生效与维护

技能由 Go embed 加载。新增包通过已有修订哈希、附属资料归档与加密运行快照机制生效；
重新编译并重启 Go 后新请求可选择，旧运行继续使用接受时冻结的内容。无需数据库迁移、额外密钥或供应商配置。
后续接入专用工具时，先核对其归属、输入、任务与素材合同，再逐项开放清单中的暂存技能。

验收范围见 [验证记录](../verification/eachlabs-skills.md)。
