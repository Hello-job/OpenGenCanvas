# 独立 Agent：后台模型配置与 Pi 接入方案

日期：2026-10-23。状态：设计稿，后台配置已部分落地。

后续实施记录：本稿中的 OpenAI 兼容连接、后台自定义推理型号及配置持久化已经落地；Pi 执行、会话和基础工具已经落地，见 [执行说明](agent-execution.md)。Agent 页面、后台默认模型/运行策略编辑、连接检查与模型试运行尚未实现。下文保留整体设计，当前已实现的字段合同与验证以 [后台配置说明](admin-configuration.md#2026-10-23openai-兼容连接与推理模型配置) 为准。

已确认：独立 Agent 入口；推理模型先走 OpenAI 兼容接口；地址、密钥、模型由后台配置。本稿将首期协议具体收敛为 HTTP `POST {baseUrl}/chat/completions`，对应 Pi 的 `openai-completions` 适配器。它指 Chat Completions，不是旧式文本 Completions。Responses、Azure 特有认证和其他原生协议不在首期范围。

总体建议：复用 `/admin/providers` 和 `/admin/models`，增加一个有实际消费者的 `/admin/agent` 设置页。连接保存认证与地址，模型保存上游型号与协议参数，Agent 设置只引用已发布模型。Pi 按每次运行的配置快照构造模型，不读取个人配置文件或内置目录作为业务配置。

## 1. 当前后台实际缺口

| 已有能力 | 当前限制 | 必要补充 |
| --- | --- | --- |
| 连接名称、Base URL、加密 API key、自定义头、启停、超时与并发 | Go 校验、数据库 CHECK、OpenAPI 和前端常量只接受 APIMart/火山 | 增加 `openai-compatible` 连接类型，沿用现有加密与公网出站规则 |
| 模型发布、排序、版本、模板参数收窄 | 只有 image/video；上游 ID 固定在 `catalog.json` | 新增 chat 接入；允许管理员输入上游 ID，独立于前台显示名 |
| 每个发布模型绑定一个连接和模板 | 数据库及 `alreadyAdded` 均限制同一连接+模板只能一次 | 自定义 chat 同连接可添加多个不同上游 ID；保留媒体模板的原约束 |
| 模型编辑抽屉、取消/离开保护、CAS 保存 | 协议与上游 ID 都是只读说明；类型显示是图片/视频二选一 | chat 专用字段与校验；类型显式处理，避免 chat 被显示成视频 |
| 已保存版本的连接测试 | 前后端只允许 APIMart；测试合同围绕其接口 | 增加兼容接口检查、模型文本/工具试运行及各自状态 |
| 公开媒体目录、图片执行解析 | `ResolveExecution` 只接受 APIMart 图片；无 Agent 默认模型 | 独立 chat 目录与执行解析、默认模型和运行限制 |

核对入口：[连接设置](../apps/server/internal/models/connection_settings.go)、[模型服务](../apps/server/internal/models/service.go)、[执行解析与测试](../apps/server/internal/models/execution.go)、供应商页面、模型编辑器、[建表迁移](../apps/server/internal/database/migrations/00003_models.sql)、[现有后台说明](admin-configuration.md)。本次是静态阅读，未运行后台验收。

## 2. 供应商连接：补一种协议连接，复用现有字段

`provider` 暂时沿用现有技术字段名，增加 `openai-compatible` 枚举；界面显示「OpenAI 兼容」。连接名称可以是实际服务商/网关名称，不要求服务商就是 OpenAI，也不因这个名称推断模型能力。

| 设置 | 来源、存储 | 默认与合法范围 | 保存、生效与消费 |
| --- | --- | --- | --- |
| 连接名称、类型、启停 | 管理员；`provider_connections` | 名称沿用 1–100 字符；类型创建后固定 | 既有版本化保存；停用阻止新运行 |
| Base URL | 管理员提供的服务端 API 根地址；现有 `base_url` | 兼容类型必填，无隐含供应商默认；沿用 HTTPS、公网主机、443、长度≤500、无用户信息/query/fragment | 规范化末尾 `/`；Go 拼固定 `/chat/completions`。不猜测补 `/v1`，不接受填完整 completion URL 后静默改写 |
| API key | 管理员；现有 `encrypted_key` | 新建必填，≤4096，禁止控制字符；编辑留空保留 | write-only；只返回 hasKey。Go 解密运行快照并注入 `Authorization: Bearer …` |
| 请求超时 | 管理员；现有列 | 120 秒，10–600 | 单次模型 HTTP 请求含流读取的上限；实际取与本轮剩余执行时间的较小值 |
| 连接并发 | 管理员；现有列 | 2，1–32 | 所有绑定该连接的 chat 模型及显式试运行共用请求槽，不按 Node 进程各算一份 |
| 自定义头 | 管理员；现有加密字段 | 默认空，≤16，沿用名称/长度/保留头校验 | 仅 Go 出站注入；不允许覆盖认证、Host、Cookie、传输控制等字段 |

新类型的 Base URL 放基础表单；超时、并发、自定义头保留高级区域。读取失败禁写、草稿/已保存区分、取消、离开保护、提交锁与 409 重新核对继续沿用。保存不发上游请求。

新连接类型仍受既有出站约束，首期不因此支持 localhost/私网推理服务。内部 Node→Go 通道使用固定部署地址，不能借此放宽供应商地址校验。

## 3. 模型接入：自定义型号，受控协议

复用模型页，增加「推理」类型。基础字段：显示名称、连接、上游模型 ID、启停。后台预置一个 `openai-compatible-chat` 协议模板，省去管理员反复选择唯一协议的操作；这个模板定义请求合同，不替任意型号声明能力。

每个前台模型仍只绑定一个接入。不把多个连接做自动路由，也不在失败后静默换模型。

| 设置 | 来源与建议存储 | 默认、范围与规则 | 消费方式 |
| --- | --- | --- | --- |
| 显示名称/启停/排序 | 复用 `published_models` | 名称≤100；新 chat 默认停用 | Agent 目录与选择器 |
| 上游模型 ID | 管理员/供应商模型文档；新增 `upstream_model` | 必填，建议 1–256 字符；去首尾空白，拒绝空白/控制字符，保留大小写、`/`、`:` 等有效型号字符 | 精确写入请求的 `model`；不要求出现在 Pi 内置目录 |
| 协议模板与修订 | 平台维护；现有 template 引用 | 首期仅 Chat Completions；连接/模板创建后固定 | 冻结适配器版本和协议默认值 |
| 兼容预设与有限覆盖 | 平台已验证预设+管理员选择；新增 `chat_config` JSONB | 默认通用保守预设；只允许后端 schema 白名单，拒绝任意 JSON 透传 | 转成 Pi `compat`；Go 同步校验实际请求字段 |
| 上下文窗口、输出上限 | 供应商文档或已核验型号预设；`chat_config` 并保存来源说明 | 无来源时不猜型号上限，可保存停用草稿；启用前补齐。正整数，输出≤上下文；建议平台输入边界上下文≤2,000,000、输出≤131,072，再收窄到型号实际能力 | Pi contextWindow/maxTokens、Go 上下文准入和输出预算 |
| 思考参数 | 型号已支持的协议参数；`chat_config` | 默认「供应商默认」，不发 reasoning 参数；可选经过验证的 `reasoning_effort` 值子集，默认值须属于该子集 | 需要时映射 Pi reasoning/thinking level；不把“用于推理”解释成一定支持可调思考强度 |
| 文本/流式/工具验证 | 平台显式测试结果；独立验证记录 | 未验证；首期只接受文本输入和普通 function tools，不提供随意勾选能力的开关 | 计算 `canRunAgent`，与管理员 enabled 分开 |

型号身份建议创建后固定，替换上游型号新建接入；名称、启停、预算与兼容配置可按版本编辑。这样历史会话引用不会因同一个 ID 被改成完全不同的型号而混淆。即便可变参数更新，历史运行仍用完整快照。

上下文数值必须包括系统提示、工具 schema、历史和当前输入，并留输出空间。Pi 的数字字段不是完整的 token 准入实现；具体 tokenizer/保守估算及余量须在接入首模型时验证，供应商返回超限仍应明确失败，不自动扩大配置或静默截断约束。

### 3.1 首期兼容设置收在高级区域

Pi v1.4.0 支持显式 `compat` 覆盖，也会按 URL/provider 做自动推断。通过我们的内部 transport 后不能依赖这种推断；由平台预设输出明确配置并冻结修订。字段依据：[官方兼容 schema](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/src/providers/compat-schema.ts)、[请求构造源码](https://github.com/earendil-works/pi/blob/v1.4.0/packages/ai/src/api/openai-completions.ts)。

| 协议差异 | 建议首期行为 |
| --- | --- |
| `max_tokens` / `max_completion_tokens` | 通用预设使用前者；高级选项可按上游合同选择后者。单次只发送一个，Go 验证数值 |
| system / developer role | 通用预设使用 system；经型号验证才使用 developer，不按名字猜测 |
| `stream_options.include_usage` | 通用预设不发送；验证支持后启用。未返回用量记 unknown，不记 0 |
| `store` | 通用预设不发送；支持该字段的预设显式发 false。省略字段不等于上游承诺不存储 |
| `reasoning_effort` | 默认省略；只有已确认值域才开放。供应商默认不等于禁用模型内部思考 |
| `strict`、特殊 tool-result 格式、reasoning 回传格式 | 普通 function tools 起步；特殊要求纳入已验证预设，不开放几十个无验证开关 |
| 缓存、采样与任意附加 body | 首期不开放；关闭隐式缓存参数与 session affinity，temperature/top_p 不主动发送，不允许覆盖 model/messages/tools |

能通文本不代表能用工具；兼容预设解决编码差异，也不等于模型能力认证。需要私有 thinking 参数或特殊回传的型号，加入对应受测预设后再开放，不把未知字段直接透传。

### 3.2 数据库与公开合同

建议新增 Goose 迁移：扩展连接 provider CHECK；给发布模型增加 nullable `upstream_model` 与受 schema 校验的 `chat_config`；为 chat 建立独立模板定义。媒体行保持这两个字段为空。

替换现有唯一约束为两类：媒体行继续 `(connection_id, template_id)` 唯一；自定义 chat 行 `(connection_id, upstream_model)` 唯一。后端判重和前端 `alreadyAdded` 同步；仅删除唯一索引会破坏旧媒体约束，不可取。

管理端模板/模型合同按 media/chat 区分，chat 协议模板不再被要求携带一个假的固定 upstreamModel。模型 revision 包含模板修订、上游 ID、chat 参数；连接 version 单独冻结。新增配置与验证结果走 GORM，不改旧迁移，不用 AutoMigrate。

建议现有 `GET /api/v1/models` 保持媒体目录，新增 `GET /api/v1/agent/models` 返回 chat 专用目录。后台类型和模板可以有 chat，画布的媒体合同不直接扩成混合列表。Agent 只返回公开 ID、显示名、revision、可用参数、canRunAgent/不可用原因和默认 ID，不返回 baseUrl、密钥、自定义头或连接快照。页面依据生成合同，不手写第二份类型。

## 4. Agent 设置：只管默认选择和运行限制

建议新增版本化单例 `agent_settings`，以 GORM/Goose 保存；实际接入运行后才开放 `/admin/agent` 导航。默认模型引用 `published_models.id`，不再复制地址、密钥或型号字符串。

| 设置 | 建议默认/合法范围 | 消费与生效 |
| --- | --- | --- |
| `defaultModelId` | null；设置时必须是启用连接下符合首期要求的 chat 模型 | 新会话未显式选模型时使用；空值明确未配置，不取排序第一项兜底 |
| `maxModelSteps` | 8；建议 1–32 | Go 每次出站前检查，限制单轮模型请求次数 |
| `maxToolCalls` | 16；建议 0–64 | Go 每次工具执行前检查；0 表示本轮不发布工具 |
| `maxOutputTokens` | 4096；建议 1–131,072，实际不超过模型配置上限 | 单个模型请求的输出预算，按所选字段含该协议定义的思考预算；不保证全部都是可见正文 |
| `maxRunSeconds` | 180；建议 10–600 | 执行开始后的整轮期限，等待队列另记；传播取消，不自动重发计费 POST |

以上运行值为平台建议，非 Pi 或供应商默认。设置采用 version CAS，一次原子保存，失败不更新页面已保存态。新 run 冻结策略，接受后不被编辑中的表单影响。同会话一个活动运行、工具串行、模型 POST 自动重试为 0 是首期固定规则，不必做设置开关。

选择优先级：本次用户明确选择 > 会话已保存选择 > 平台默认。任何明确选择失效都返回可理解的错误，不跳到另一收费模型。后台停用当前默认模型可生效，但默认引用显示不可用；新会话需选择其他可用模型或由管理员重新设置默认，不能自动回退。停用阻止新运行；已接受运行依旧遵循冻结配置，另有显式停止接口。

连接并发是共享执行约束，建议为新 chat 通道实现数据库请求槽/租约，同连接不同型号、多个 Worker 和测试请求一起计数。为遵守运行快照，派发时采用“当前配置上限与活动运行快照上限的较小值”，配置收紧只阻止新请求槽，不中断正在返回的流；配置放宽不突破旧 run 的快照上限。这不是现有图片并发逻辑已经自动覆盖的能力。

## 5. 检查与试运行

三个结果独立保存、独立显示，不能共用一个 `lastTestOk` 宣称全部通过：

1. **配置保存**：本地结构、权限、版本与字段检查，无上游请求。
2. **连接检查**：明确支持无计费 `GET {baseUrl}/models` 的服务可以检查认证/连通；不支持返回「不支持此检查」，不能据此认定聊天不可用。模型发现只辅助填 ID，不批量启用，也不推断工具、思考或上下文能力。首期可先保留手填。
3. **模型试运行**：管理员明确点击，提示可能产生费用；文本测试一条短流，工具测试最多两次模型请求，使用无业务副作用的固定回显工具，验证完整 tool-call→result→最终回复。测试不是生产工具执行通道。

建议 `model_verifications` 保存 model ID、model revision、connection version、compat revision、测试类型、状态/稳定错误码、时间与已知 usage；请求以 requestId 幂等提交，结果未知不自动重发。具体用量未知如实保留。网络请求不持有长数据库事务，落结果时核对版本；旧测试不能给新配置盖通过章。

建议首期正式 Agent 目录要求启用且对应配置的文本流/工具闭环测试通过；未通过的模型仍可保存草稿和在管理员测试入口排查。设置为启用本身不触发试运行。更新地址、密钥、型号参数或兼容预设使相关验证过期；新版本重新显式验证，旧运行快照不受影响。已验证不承诺供应商永远兼容。

可增加管理端 `POST /api/v1/admin/models/{id}/test-runs` 与结果查询；由 Go 校验管理员身份、CSRF、预期模型/连接版本、限额及加密快照，并按统一执行通道调度。现有连接测试合同需要扩为可表示 unsupported/unknown，而非强塞进 bool 成败。

## 6. 后台配置如何进入 Pi

```text
管理员保存连接 + chat 模型 + Agent 设置
  → Go 在接受用户发送时解析并冻结配置
  → PostgreSQL 保存 run/快照，与 River 作业同事务提交
  → Node 获得非敏感模型描述、消息、工具和限域令牌
  → Pi 编码 Chat Completions 请求，受控 fetch 回到 Go
  → Go 校验 run/step/代次与快照，注入真实地址和密钥
  → 固定 /chat/completions 出站，流式响应交回 Pi
  → Pi 形成消息/工具调用；Go 持久化并执行业务工具
```

| 后台/服务端信息 | Pi 映射与边界 |
| --- | --- |
| 发布模型 UUID | OpenGenCanvas 业务引用，保留在 run；不要当成上游 `model` |
| `upstream_model`、显示名 | Pi Model.id、name；从每次冻结快照构造，不用 `getModel()` 查固定清单 |
| 协议模板 | Pi `api: openai-completions`；稳定的应用自定义 provider 标识 |
| Base URL | Go 权威读取和构造真实 URL；Pi 可用固定占位 baseUrl，由注入 fetch 接管，不能全局 fetch 回退 |
| API key、自定义头 | 保留在 Go 加密快照，Node 和浏览器均不接收；SDK 构造只使用无权限占位 key，Go 丢弃这个头 |
| 窗口/输出/兼容/思考配置 | Pi contextWindow/maxTokens/compat/reasoning 和请求选项；由应用映射器控制，不原样执行管理端任意 JSON |
| 工具白名单与 schema | Pi 工具定义；execute 调 Go 的已授权业务接口，Go 再校验 owner、参数、次数、幂等与副作用 |
| usage/cost | usage 按真实结果或 unknown；未配置可靠价格不展示金额。若 Pi 类型需要数字 cost 可用内部占位，但不得据此宣称免费或真实账单为 0 |

Go 出站只接受该 run 冻结协议的请求：校验 model、messages/工具定义来源、tool choice、输出值域、完整 body 大小与允许字段；真实 URL 和头由 Go 构造。固定 POST 路径、禁代理/重定向、公网 DNS/IP 验证继续使用现有 outbound。Node 的内部令牌不能转发给上游。

适配器显式指定 HTTP fetch、retry=0、受控 env/认证来源；关闭自动传输切换与未经配置的额外参数。模型能给出一个工具调用，不代表可以执行任意业务。首批仍为模型目录读取、会话产物读取和创作草稿保存；图片生成沿用后续提案确认与既有队列。

会话只保存模型选择；每次 run 独立冻结连接 version、模型 revision、兼容预设修订、Agent 策略 version 及加密执行策略。管理员改配置影响新 run；同一轮工具返回后的下一次模型请求继续用原快照。浏览器刷新只恢复会话与事件，不重发模型请求。

## 7. 后续实施范围与验收

实施顺序建议：先补连接/chat 模型配置与迁移合同 → 验证 Pi 受控 transport → 接上显式文本/工具测试 → 接默认模型与完整会话运行。现在不创建空配置页、路由、迁移或运行服务。

| 验收层 | 必须覆盖 |
| --- | --- |
| 真实 PostgreSQL | 连接加密、同连接多型号与旧媒体唯一性、CAS 冲突回滚、默认模型关联、测试版本失效、快照与作业同事务、跨进程并发槽 |
| 模拟上游/Pi | 实际 URL 拼接、Bearer 认证注入、两种 token 字段、可选字段省略、分片工具参数、工具闭环、usage 缺失、超时/取消/断流、未知 POST 不重发、无 fetch 逃逸 |
| 权限与出站 | 管理员/普通用户边界、会话 owner、私网/重定向/DNS 防护；响应、错误、日志、浏览器缓存和 Node 输入无供应商凭据 |
| 正式浏览器 | 编辑/取消/未保存离开、读取失败禁写、409 重载、同连接多模型、媒体与 chat 目录隔离、无默认/停用提示、显式试运行与独立状态 |
| 真实供应商 | 有有效配置后单独授权测试文本流、工具往返、实际 usage/错误；不能由 GET /models 或模拟上游替代 |

本轮只梳理配置与接入设计，并同步总体架构稿；没有安装 Pi、修改业务代码、执行迁移或调用推理模型。上表是未来验收条件，不是本次通过的测试。
