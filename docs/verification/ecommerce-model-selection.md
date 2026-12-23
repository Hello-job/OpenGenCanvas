# 电商模型选择调研（2026-11-08）

本轮只核对，不修改模型选择策略或发起生成。

后续状态：用户已确认采用后台按功能配置。该映射现已实现，前台模型选择器已移除；以下保留修改前调研证据，不代表当前实现。当前合同与验证见 [电商配置验收](ecommerce-configuration.md)。

## OpenGenCanvas 当前实现

`apps/web/src/pages/tools/product-set/hooks/use-product-set.ts` 从正式模型目录筛选 canGenerate 的图片模型，要求至少一张参考图容量，爆款复刻至少两张，并排除视频参考模型。初始化选择目录中第一个满足条件的模型；没有现有 settings 时才设置，不覆盖当前手选或历史复用值。详情页优先 16:9，其他工具优先 1:1；精修/换色等根据参考图选择支持比例。

因此用户通常无需主动打开模型选择器即可使用默认模型；目录没有可用接入、历史模型停用或配置修订变化等情况仍需要配置或重新选择。默认值来自目录顺序，不是按任务质量、成本、编辑保真度评估后的推荐。可在折叠的“模型与参数”里手动更换。五类独立电商页也没有通过 Agent Skill 自动选择模型。

## PixPix 页面观察

在已登录工具弹层依次核对商品套图、A+/详情页、爆款复刻、产品精修、产品换色。五类表单均未提供模型/供应商选择。用户配置商品图、平台、语言、比例、模块、复刻程度、精修选项或目标色等业务输入，然后按工具生成。结论只覆盖本轮观察的五类电商工具表单，不代表其普通图片生成器或其他入口没有选模型。

## 公开客户端证据

已有 Craft Deep 证据 `ev_38580be59131542de696ddbf54274f151c74f41305c5def6ce1129528bb2fdf9`（本轮 finding fnd_6）。本轮从原 public URL 重读 `9803-1490356a42f7ae5e.js` 并核对 SHA256，与已分析 chunk-46 完全一致。

chunk-46 约字节 16300 的 ToolsFormProvider：从 activeMenuKey 经 Rb 得到逻辑 modelId，再从 toolModels 按 ID 获取 formComponentConfigs，向表单提供 modelId 和配置。各表单提交该 modelId 与完整 toolParams。chunk-45 中公开映射：

| 工具 | 逻辑服务 ID |
|---|---|
| 商品套图 | tool-generation-product-suite |
| A+/详情页 | tool-generation-a-plus-detail |
| 爆款复刻 | tool-generation-bestseller-replica |
| 产品精修 | tool-generation-product-retouch |
| 产品换色 | tool-generation-product-recolor |

这是工具入口的逻辑路由，不足以确定底层供应商、具体模型或后台是否动态切换。未调用私有生成接口、未上传资料、未发起付费任务。

## 对齐建议

由后台为每个工具配置经过验证的默认模型/接入，前台默认按工具运行；用户模型覆盖如需保留，继续在高级设置中按需展开。后台映射必须进入正式持久化、能力校验、报价和生成消费链路，不能只隐藏现有选择器。OpenGenCanvas 当前尚未实现这一层工具到默认接入的配置映射，不应把现有“首个可用”描述成智能选型。
