# OpenGenCanvas

**面向短剧和电商团队的 AI 创作平台，支持多人协作和私有化部署。**

把一份剧本拆成分镜，把一张商品照做成整套广告图。在 OpenGenCanvas 的无限画布上，每个镜头、每张图都可以单独修改，团队成员还能同时处理不同的素材。

[运镜演示](#导演工具箱与-3d-运镜) · [管理后台](#运营自己的创作平台) · [快速部署](#docker-compose) · [接入模型](#供应商与模型) · [本地开发](#本地开发) · [桌面端自助打包](#桌面端自助打包) · [项目文档](#项目文档)

![OpenGenCanvas 开源 AI 创作工作台，沿海公路上的骑手](docs/readme/opengencanvas.png)

## 用 OpenGenCanvas 做什么

| 短剧工作室 · 15 秒的公路短片 | 营销工作室 · 一只水壶的四种拍法 |
| --- | --- |
| ![沿海公路的四个镜头和短剧助手的修改指令](docs/readme/short-drama.jpg) | ![从水壶原图生成窗边主图、背包场景、吸嘴特写和手提展示图](docs/readme/product-shots.jpg) |
| 上传剧本，让短剧助手整理角色和分镜。对照参考帧、时长和运镜，直接告诉它「把第 3 镜拆成两个特写，总时长保持 15 秒」。 | 上传水壶原图，让营销助手提炼卖点，生成主图、场景图和细节图。吸嘴角度不对？只重做那张特写，保留另外三张。 |

### 从第一张参考图到视频

- **OpenGenCanvas Agent** 提供 [180 多项创作技能](docs/creative-skills.md)。引用画布上的素材，生成角色三视图和场景设定，后续镜头可以沿用同一套参考图。
- **九宫格分镜**可以一次预览多种构图。用「宫格切分」拆出喜欢的画面，单独重绘或扩图，也能从生成历史里选回上一版。
- **图生视频**可以直接用选好的分镜作首帧。生成后支持裁剪、截帧和音画分离，还能为台词配音，制作背景音乐和环境音效。

只想处理一张图或一段视频？从 **AI 工具**直接进入抠图、智能补光、多尺寸扩图或视频局部重拍。

### 导演工具箱与 3D 运镜

| 导演工具箱 · 镜头与调色 | [3D-BOX](docs/studio.md) · 环绕运镜预演 |
| --- | --- |
| <img src="docs/readme/director-toolkit.gif" width="480" alt="在导演工具箱里切换摄影机和镜头，拖动分界线对比调色前后"> | <img src="docs/readme/3d-camera.gif" width="480" alt="在 3D-BOX 里导入沿海赛道和赛车，手绘相机路径并播放环绕镜头"> |
| 转动拨盘选机身、镜头和光圈，拖动白线对比调色前后的画面。 | 在顶视图沿车身画一道弧线，点击播放，预览环绕赛车的镜头。 |

### 和团队一起改稿

制作《沿海公路》的 15 秒预告时，一位成员在改拍摄备注，另外两位同时调整开场和结尾。不同颜色的光标标出每个人的位置。有人正在编辑的镜头会显示姓名并临时锁定，避免彼此覆盖。

![四人协作制作《沿海公路》，三位协作者分别编辑拍摄备注、开场镜头和结尾远景](docs/readme/team-canvas.jpg)

在[团队空间](docs/team-resource-scopes.md)里共享画布和素材，按成员设置查看、编辑和管理权限。个人画布与团队项目分开管理。

## 运营自己的创作平台

OpenGenCanvas 自带官网、创作工作台和独立管理后台（`/admin`）。以前面的水壶广告图为例，在「创作配置」里把常用场景做成图片模板，为「商品套图」选好模型和默认分辨率，再到「模型管理」里试算每张图要收多少积分。

| [官网与作品展示](docs/opengencanvas-website.md) | [积分与充值](docs/verification/payments.md) |
| --- | --- |
| ![OpenGenCanvas 官网首页，提供演示视频、AI 工具和工作台入口](docs/readme/website.jpg) | ![充值与赠送设置，展示注册和签到奖励、短剧体验包售价及限购数量](docs/readme/credits.jpg) |
| 访客可以先看作品案例和演示视频，再从首页进入图片、视频工具或画布。 | 在「用户运营 → 积分运营」设置注册和签到奖励，也可以给体验包设定售价、库存和每人限购数量。 |

| [模型上架与定价](docs/channel-offers.md) | [多渠道自动选路](docs/model-channel-refactor.md) |
| --- | --- |
| ![模型上架与定价，按渠道对照同一模型的上架状态、用户售价和采购价](docs/readme/admin-pricing.jpg) | ![自动选路，展开 Seedream 4.5 的电商创作和影像工作室两条供应线路](docs/readme/admin-routing.jpg) |
| 按上架状态筛选模型，对照各渠道的采购价调整积分售价。可按图片生成次数、视频时长或文本 Token 用量计费。 | 同一个模型可以接入多条线路。用户只需选模型，后台按优先级选路，同级线路按权重分配请求。 |

| [图片模板](docs/image-templates.md) | [创作技能](docs/creative-skills.md) |
| --- | --- |
| ![图片模板按封面展示商品组图、商品长图、产品精修和换色等模板的发布状态与版本](docs/readme/admin-templates.jpg) | ![创作技能的精选视图，展示短剧编剧助手、分镜可视化和三维质感商品广告等技能](docs/readme/admin-skills.jpg) |
| 把常用提示词做成模板，让用户选择背景和风格。换一款商品，上传新图就能沿用同一套拍法。 | 按短剧、电商、动画等场景整理技能，替换封面，把团队常用的分镜设计、产品广告等技能设为精选。 |

*后台截图中的渠道、价格和积分均为演示数据。*

- [**电商工具**](docs/ecommerce-tools.md)支持为商品套图、详情页、精修和换色分别指定模型，也能替换工具封面和示例图。
- [**Agent 记忆**](docs/agent-memory.md)可按需开启，让 Agent 跨对话记住用户偏好。管理员可以指定提取记忆的模型。
- [**团队积分**](docs/credits-configuration.md)由团队负责人或管理员按成员分配。平台管理员可以查看成员额度和积分流水。
- [**调用日志**](docs/verification/channel-operations.md)可以按订单查看排队、供应商处理和文件归档各花了多久，还能导出明细对账。
- [**资源与存储**](docs/platform-settings.md)可限制账号上传量、画布数和并发任务数。素材可存到本地、阿里云 OSS 或腾讯云 COS。

**模型网关**支持官方直连、第三方中转和自建渠道。需要自建中转站时，可单独启用 Compose 提供的 [New API 服务](docs/admin-deployment.md#可选-new-api)。

## Docker Compose

首次部署请准备 Docker Compose、Make 和 Node.js。克隆仓库后，在项目根目录执行以下命令。把示例邮箱换成自己的邮箱，按提示设置管理员密码。

```sh
git clone https://github.com/Hello-job/OpenGenCanvas.git
cd OpenGenCanvas
make env
docker compose up --build -d
docker compose exec server opengencanvas admin init --email you@example.com
docker compose exec server opengencanvas smoke
```

**已有部署请先看[升级说明](docs/admin-deployment.md#opengencanvas-命名升级)。** 升级时保留原 Compose 项目名、数据库名和用户名，避免挂载空卷。服务端命令为 `opengencanvas`，Agent 命令为 `opengencanvas-agent`。

打开 [官网](http://127.0.0.1:3030) 了解产品，或登录 [创作工作台](http://127.0.0.1:3030/workbench) 新建画布。管理员从 [管理后台](http://127.0.0.1:3031/admin/) 配置用户和模型。

默认用 `serve` 同时运行 API 与后台任务。需要分别扩容时可用 `make compose-split`，连同 Grafana 和告警一起启动可用 `make compose-observed`。切换前请看[进程角色、数据库预算与监控验收](docs/verification/infrastructure-p0.md)。

**第一次体验可以先不接模型。** 拖入几张参考图，添加文本备注，试试分组和连线。`smoke` 只检查服务、数据库和任务队列，不调用外部模型。

<details>
<summary>端口、数据持久化与部署注意事项</summary>

- `make env` 运行 [初始化脚本](scripts/init-env.mjs) 生成本地配置。没有 Node.js 时，可从 `.env.example` 创建 `.env`，自行填写数据库密码和所需密钥。
- 默认使用本机 3030 和 3031 端口。若端口被占用，先停止对应的开发服务，或在 `.env` 中同步修改 `WEB_PORT`、`ADMIN_PORT` 及对应的 `PUBLIC_URL`、`ADMIN_PUBLIC_URL`。
- Compose 包含 PostgreSQL 17、pgvector、Caddy、前后台、Go 服务和实时协作服务。数据库健康检查通过后自动运行迁移，迁移成功后启动 Go 服务。修改代码或依赖后需要重新构建镜像。
- 数据库和媒体使用持久卷。构建上下文排除 `apps/server/data/` 和根目录 `data/`。请备份数据库、媒体和 `.env` 中的主密钥。
- 默认仅监听本机，公开部署前请配置域名与 HTTPS、固定镜像版本并验证备份恢复。已有实例升级请先阅读[升级清单](docs/channel-offers.md#一次性升级与复核)。

```sh
docker compose down       # 停止容器，保留数据卷
```

不要使用 `down -v`，除非明确打算删除数据库和媒体数据。数据库迁移只提供显式升级入口，不自动回滚生产数据。

生产页面分为 `apps/web` 与 `apps/admin` 两个 Node 服务。分别运行 `pnpm build:web`、`pnpm build:admin`，再在对应应用运行 `pnpm start`（同主机运行时设置不同 PORT）。Compose 已包含两套独立 Dockerfile，网关以两个入口分别服务前台（3030）和后台（3031），两边的 `/api/*` 都直接转发 Go；开发代理不会被编译进生产包。仅更新后台可运行 `docker compose up -d --build --no-deps admin`，首次应用此拆分时需执行 `docker compose up -d --build` 同步网关和服务。详见 [管理端部署](docs/admin-deployment.md)。

</details>

<details>
<summary>可选的 OSS 静态资源</summary>

Compose 网关可从 OSS 读取工具封面、示例和图片模板。用本机配置的 `ossutil` 上传对应目录，保留相对路径。官网素材位于 `apps/web/public/marketing/opengencanvas/`，当前由 Web 服务提供。

```sh
oss_bucket=your-bucket
oss_profile=your-profile
ossutil cp -r --profile "$oss_profile" apps/web/public/tool-covers/ "oss://$oss_bucket/opengencanvas-static/tool-covers/"
ossutil cp -r --profile "$oss_profile" apps/web/public/tool-examples/ "oss://$oss_bucket/opengencanvas-static/tool-examples/"
ossutil cp -r --profile "$oss_profile" packages/ui/public/image-templates/ "oss://$oss_bucket/opengencanvas-static/image-templates/"
```

确认 OSS 或 CDN 的 HTTPS 域名能读取该前缀后，在 `.env` 设置 `OPENGENCANVAS_STATIC_OSS_ORIGIN=https://assets.example.com` 和 `OPENGENCANVAS_STATIC_OSS_PREFIX=/opengencanvas-static`，再用 `docker compose up -d --no-deps gateway` 更新网关。网关保留浏览器访问路径，OSS 读取失败时使用本地资源。清空域名可恢复本地读取。用户上传和生成文件仍由后台的存储设置管理。

</details>

## 供应商与模型

**首次使用**，打开[供应商与模型](http://127.0.0.1:3031/admin/providers)，点击「中转站插件」。已有渠道时，从右上角的「…」菜单打开。默认选中推荐的 APIMart，核对地址后填入 API Key，点击「验证并上架」。系统会自动检查账户，按密钥可见的模型目录配置图片、视频、音频和对话。检测不发起生成。也可切换到 OpenRouter、硅基流动、DMXAPI 或本地插件。

模拟计费下，快速上架保存每次操作 1 积分的试算售价。站内用户的调用会消耗你的中转站额度。正式计费前请调整售价。已开启正式计费的站点接入后需自行定价上架。

[各站支持范围与社区插件开发](relay-plugins/README.md) · [复制 JSON 模板](docs/examples/relay-plugin.json)

### 手动接入

1. 在「模型管理 → 供应商与模型」点击「新增渠道」，填写连接信息，选择或添加需要的模型，核对它支持的参考素材和生成规格。
2. 在「模型管理 → 模型上架与定价」选择渠道和模型，设置积分售价并上架。完整步骤见[渠道接入与定价](docs/channel-offers.md)。
3. 回到工作台，新建图片节点，选择刚上架的模型，输入提示词生成第一张图。若要让 Agent 拆解剧本，还需上架支持相应能力的对话模型。

**新部署默认试算积分。** 试算只影响平台内的积分扣除，真实模型调用仍可能产生供应商费用。面向用户收费前，请在「资源与运行策略 → 生成计费」核对并启用[正式计费](docs/generation-credit-lifecycle.md)。

<details>
<summary>图片生成示例、连接排查与存储</summary>

### APIMart 图片生成

APIMart 插件已填写连接地址 `https://api.apimart.ai/v1`。在安装结果里展开「图片」查看已接入的模型。上架后可在画布选择有权限的 Seedream 或 Nano Banana 等模型。生成结果可从节点下载，也可以从生成记录放回画布。提交结果未知时，先核对上游任务，避免重复付费。

如果本机 TUN 代理把域名解析成 `198.18.x.x` 等 Fake-IP，连接会被阻止。可在 `.env` 设置 `OUTBOUND_DNS_URL=https://1.1.1.1/dns-query` 后重启 Go，独立解析真实公网 IP。默认留空使用系统 DNS。此选项不修改系统代理，也不放开私网、证书或重定向检查。解析器需支持 JSON DNS-over-HTTPS，地址必须是带有效证书的公网 IP 字面地址，不能填需要 DNS 解析的域名。

本地图片默认保存在 Go 工作目录的 `data/media`（本地 `make api` 对应 `apps/server/data/media`），可用 `LOCAL_STORAGE_PATH` 指定绝对路径。Compose 固定 `/data/media` 并挂载持久卷。备份包含数据库、媒体和 `.env` 的主密钥。后台可选择本地、OSS 或 COS。S3 与媒体清理暂未接入。

资源与运行策略、OSS 和 COS 的配置见[平台设置](docs/platform-settings.md)。

</details>

<details>
<summary>密钥备份、模型升级和推理配置</summary>

`make env` 为新安装生成 `MODEL_ENCRYPTION_KEY`，已有 `.env` 缺少该字段时追加该密钥。它是独立的 32 字节 base64 密钥，服务端使用 AES-256-GCM 加密供应商密钥。请将 `.env` 与数据库一并备份，已有连接后不要重新生成或替换它。缺少该字段时供应商写入不可用，画布不回退到内置演示模型。使用外部环境变量部署时可用 `openssl rand -base64 32` 生成并妥善保存。

从旧版本升级前请先按[切换清单](docs/channel-offers.md#一次性升级与复核)备份并演练。迁移 00161 与 00162 只转换可确定的配置，保留余额、订单和流水。同步更新 API、Worker、后台和前台。保存和上架不会发起付费请求，供应商权限需要单独验证。

后台页面和字段合同见 [后台配置合同](docs/admin-configuration.md)。供应商请求头加密保存，读取只返回已配置状态。连接超时和并发已由图片执行模块消费。模型参数覆盖会实时进入画布目录，不能超出内置模板支持范围。

### OpenAI 兼容推理配置

在渠道中选择预设或自定义推理协议，填写上游型号、上下文、输出上限和能力依据。按需启用用量回传、图片或视频输入以及脚本创作。详见[后台配置说明](docs/admin-configuration.md)。

Agent 会话自动压缩复用 Pi。跨对话记忆使用 Mem0 OSS + pgvector，在后台「创作配置 → Agent 记忆」独立配置。迁移 00029 前安装 pgvector（Compose 已提供构建镜像）。默认不启用付费记忆调用。详见 [Agent 记忆部署与配置](docs/agent-memory.md)。

Pi 后端执行、持久会话与基础工具已接入。管理员可单独试运行草稿或已发布模型。详见[执行说明](docs/agent-execution.md)。

</details>

## 本地开发

建议使用 Node.js 24（最低 22.19.0）、pnpm 10.28.2、Go 1.26.1+ 和 PostgreSQL 17。数据库迁移前请安装 [pgvector](docs/agent-memory.md)。

```sh
make env           # 生成本地配置，补齐缺失的密钥
make install       # 使用锁文件安装前端/Go 依赖
make db-local      # 可选：使用本机 initdb/pg_ctl 创建隔离数据库
make migrate
make admin-init ADMIN_EMAIL=you@example.com  # 首次初始化，按提示设置密码
```

`make db-local` 在 `.runtime/postgres` 创建独立开发库，默认端口为 55432。使用已有开发库时跳过这一步，并设置 `.env` 中的 `DATABASE_URL`。停止本地库用 `make db-stop`，保留数据目录。

在两个终端分别启动服务。

```sh
make api           # Go API + River worker，127.0.0.1:8088
```

```sh
make dev           # 前台 http://127.0.0.1:3030，后台 http://127.0.0.1:3031/admin/
```

服务启动后运行 `make smoke` 检查任务队列。要体验多人协作，启动 Docker 后运行 `make realtime-local`，用两个有编辑权限的账号进入同一张团队画布。结束时运行 `make realtime-stop`。[协作配置](docs/team-canvas-collaboration.md)

<details>
<summary>开发代理、会话与访问地址</summary>

前台和后台通过各自的 Nitro 开发代理把 `/api/*` 转发到 Go。未登录的管理员先进入前台登录页，登录后返回原后台地址。两端共用同一主机的 HttpOnly 会话 Cookie，后台仍会校验管理员权限。

- `API_PROXY_TARGET` 控制开发代理，`API_INTERNAL_URL` 控制 SSR 会话读取，默认均为 `http://127.0.0.1:8088`。
- `PUBLIC_URL` 与 `ADMIN_PUBLIC_URL` 在前端启动或构建时读取，Go 启动时校验。两者使用相同协议和主机，端口可以不同。较早的 `.env` 需要补充 `ADMIN_PUBLIC_URL=http://127.0.0.1:3031` 并重启 Go。
- `HTTP_ADDR` 控制 Go 监听地址。开发和生产环境的代理配置见[管理端部署](docs/admin-deployment.md)。

</details>

## 桌面端自助打包

在目标系统上准备好 Node.js、pnpm、Rust 和 [Pake 所需的系统依赖](https://github.com/tw93/Pake/blob/main/docs/cli-usage.md)，在仓库根目录执行任一命令。

```sh
pnpm desktop:pack                                  # 默认打开 http://127.0.0.1:3030/workbench
pnpm desktop:pack http://127.0.0.1:4040/workbench  # 改用自己的前台地址
```

命令按需下载 Pake，产物写入 `dist/desktop/`。可在 [deploy/desktop.json](deploy/desktop.json) 修改默认地址、名称、图标和窗口大小，图标路径相对于 `dist/desktop/`。查看其他参数用 `pnpm desktop:pack --help`。

桌面应用只打开指定的工作台，使用时需保持[本地服务](#本地开发)或 [Docker Compose](#docker-compose) 部署运行。账号、存储和模型沿用该服务的配置。地址会写入应用，请勿在 URL 中携带密钥或令牌。

## 项目文档

| 主题 | 入口 |
| --- | --- |
| 创作 | [创作技能与选模](docs/creative-skills.md) · [分镜脚本](docs/script-nodes.md) · [提示词引用](docs/canvas-prompt-references.md) · [3D 运镜](docs/studio.md) |
| 画布与协作 | [交互设计](docs/design/canvas-interactions.md) · [节点与保存](docs/canvas-node-design.md) · [实时协作](docs/team-canvas-collaboration.md) · [团队素材](docs/team-resource-scopes.md) |
| 账户与权限 | [管理员初始化与 SMTP](docs/accounts-and-permissions.md) · [团队角色](docs/teams-scopes.md) · [Google 登录](docs/google-sign-in.md) |
| 模型与运营 | [模型接入](docs/model-integration.md) · [后台配置](docs/admin-configuration.md) · [积分与团队额度](docs/credits-configuration.md) · [充值与升级](docs/channel-offers.md) |
| Agent | [会话与执行](docs/agent-execution.md) · [附件与视觉模型](docs/agent-rich-input.md) · [记忆](docs/agent-memory.md) · [能力与验收](docs/agent-harness-completion-plan.md) |
| 外部接入 | [远程 MCP](docs/agent-connectors.md) · [OpenGenCanvas CLI](docs/agent-connectors.md#opengencanvas-cli) · [飞书文档与云盘](docs/feishu-integration.md) |
| 工程 | [技术栈](docs/technical-stack.md) · [架构](docs/architecture.md) · [管理端部署](docs/admin-deployment.md) · [工程验证](docs/engineering-validation.md) |

<details>
<summary>画布保存与恢复</summary>

进入工作台点击「新建画布」，每张画布有独立网址。`/canvas` 默认打开最近一张画布，没有时创建。

停止修改约 500ms 后自动提交，连续修改最多等待约 2 秒。保存请求串行发送，只上传变化的节点和连线。左上角「已保存」表示服务端已确认。保存失败会保留本浏览器 IndexedDB 草稿并显示重试。刷新时先核对在途请求是否已提交，再恢复后续输入。冲突时不覆盖服务器，可另存草稿副本。

图片节点保存素材引用，生成期间离开页面，返回画布后仍可查看结果。删除节点会清理相关连线，保留生成记录和图片文件。

个人画布一次由一个页面编辑，其他页面可以查看或接管。团队画布允许多人同时编辑不同节点，同一节点同一时间由一个页面编辑。详见[团队画布协作](docs/team-canvas-collaboration.md)和[共享光标验收](docs/verification/team-canvas-cursors.md)。

本地草稿依赖原浏览器数据和标签会话恢复，不能代替服务器保存与备份。清理浏览器数据会清除未同步的内容。备份仍需数据库、媒体目录及主密钥。具体接口、容量上限和恢复语义见 [节点与保存设计](docs/canvas-node-design.md)。

</details>

<details>
<summary>创作技能、模型选择和外部客户端</summary>

从工作台进入 `/agent`，选择技能并发送创作要求。可引用画布图片，上传图片、PDF、DOCX 和文本文档。模型能否读取图片取决于它的视觉能力。请在使用生成的商品图前核对实物细节。

你可以指定图片和视频模型。未指定时，常规创作技能会根据参考图数量、画幅等条件，从当前账号可用的模型中匹配。使用询问模式时，先确认方案再生成。自动模式仍受预算和任务数量限制。

刷新先核对尚未确认的请求。结果未知时不自动重发。点击“核对并重试原请求”复用同一编号与内容。后端取消和运行失败不删除已保存草稿。缺口与来源见 [核心创作技能](docs/creative-skills.md)。

外部客户端可以通过[远程 MCP](docs/agent-connectors.md) 委托 Agent。安装 [OpenGenCanvas CLI](docs/agent-connectors.md#opengencanvas-cli) 后也能从终端继续对话。

```sh
make install-agent-cli
opengencanvas-agent login
opengencanvas-agent
```

飞书支持“创建应用 → 用户授权”两步引导、Docx/Wiki 读取、文档搜索和云盘目录浏览。普通流程直接进入飞书官方创建与授权页面。完整权限目录与用户/应用身份选择收进按需打开的高级设置，应用权限可复制到飞书后台批量导入。旧连接可补充授权，无需重新创建应用或手动填写 App ID/Secret。新增权限对应的业务工具需另行接入。权限添加位置与使用说明见[飞书连接](docs/feishu-integration.md)。

</details>

<details>
<summary>工程结构、检查与生成命令</summary>

OpenGenCanvas 使用 React、TanStack Start 和 React Flow 构建前端，Go 提供 API 和后台任务，PostgreSQL 保存业务数据，River 处理异步作业，Centrifugo 负责团队画布的实时通知。

前端按职责放在 `routes`、`pages`、`components`、`layouts`、`services`、`hooks`、`stores` 和 `lib` 等目录。具体分工见技术栈文档。业务界面使用 Tailwind，共享主题在 `packages/ui/src/styles/theme.css`，应用入口在各自 `src/styles/globals.css`，React Flow 适配在同目录 `react-flow.css`。不再把页面、请求和状态全部放进 `features`。

HTTP 路由按业务组织在 `apps/server/internal/httpapi/<domain>`，黑盒/集成测试集中于 `httpapi/__test__`。Go 默认递归模式会跳过该目录，因此根检查命令和 CI 均显式包含它，详见 [HTTP 目录说明](apps/server/internal/httpapi/README.md)。

数据库操作采用 GORM。业务字段通过 Go 结构体维护，结构升级仍用 Goose SQL 迁移。无需安装或执行 sqlc，不使用启动时 AutoMigrate。节点一行一条、data JSONB、独立连线和批量事务保存的设计不变。

```sh
pnpm format              # Oxfmt 格式化前端/Node，gofmt 格式化 Go
pnpm format:check        # 只检查格式，不修改文件
pnpm lint                # Oxlint + Go 可读性检查，新增问题阻止通过
pnpm lint:fix            # 前端安全修复，随后检查 Go（不自动改写业务逻辑）
pnpm check               # 前后端格式/lint、TS、测试、生产构建
make check               # pnpm check + Go test/vet
pnpm go:setup            # 安装固定版本 Go lint 工具和本地提交检查
pnpm go:check            # 仅检查 Go 格式及新增可读性问题
pnpm go:lint:all         # 查看全部历史问题（有问题时返回失败）
pnpm go:lint:baseline:prune # 清理后缩减历史基线，不允许新增/恶化问题
make generate            # 从 OpenAPI 重生成前端类型
make test-teams          # 团队、原登录和历史账号回填，逐项使用隔离 PostgreSQL
make test-resource-scopes # 团队资源、历史资源迁移与个人媒体回归，真实 PostgreSQL/River
make test-canvas-collaboration # 团队画布与节点锁回归
make test-credits        # 积分配置、账本、并发及团队资源回归，隔离 PostgreSQL
make test-credit-execution # 生成计费、未知结果和业务回归，隔离 PostgreSQL/River
make test-auth           # 自动创建/删除隔离库，账户、模型和图片任务集成测试，需 psql 和创建数据库权限
go -C apps/server test ./... ./internal/httpapi/__test__ # Go 全包及独立 HTTP 测试
make test-integration    # 仅对 .env 指向的独立开发/测试数据库运行
make smoke               # 正在运行的 worker 端到端诊断
```

前端工具链采用 Oxlint 1.89.0 + Oxfmt 0.74.0，配置位于 `.oxlintrc.json` / `.oxfmtrc.json`，基础缩进与换行由 `.editorconfig` 统一。使用 2 空格、单引号、无分号和 100 列。生成路由/类型、构建目录、原型和研究资料排除在检查外。格式化范围为 `apps/web`、`apps/admin`、`packages`、Node 脚本和相关配置，OpenAPI YAML 保留现有排版。Go 使用 gofmt 与 golangci-lint 2.13.2，统一通过根命令检查。

VS Code / Cursor 打开项目后安装推荐的 **Oxc** 扩展（`oxc.oxc-vscode`），即可在 JS/TS/TSX、JSON 和 CSS 保存时格式化，JS/TS 显式保存时同时执行安全 lint 修复。未安装扩展也可直接使用上述命令。参见 [Oxlint 配置](https://oxc.rs/docs/guide/usage/linter/config.html) 与 [Oxfmt 编辑器配置](https://oxc.rs/docs/guide/usage/formatter/editors.html)。

Go 保存时由官方 `golang.go` 扩展执行 gofmt，并通过仓库脚本按相同基线检查当前包。推荐扩展配置已包含 Oxc 和 Go。`make install` / `pnpm go:setup` 将精确锁定的 golangci-lint 安装到忽略的 `.runtime/tools/`，并启用 `.githooks/pre-commit`。已有自定义 hook 不覆盖，需要将 `node scripts/go-quality.mjs staged` 接入原 hook。提交检查只读取暂存快照，不修改暂存区或工作区。GitHub 的 Go quality 工作流在后端及检查配置变更时执行同样检查和 Go test/vet。远程运行结果以实际 CI 为准。

Go 可读性规则见 `.golangci.yml`：120列、函数100行/60语句、认知复杂度25、选定 revive 规则，以及必须说明理由的精确 `nolint`。场景测试仅豁免长度/复杂度，结构体标签仅豁免行宽。现有债务记录在 `.golangci-baseline.json`，按文件、规则、源行/函数诊断指纹和出现次数精确匹配。新增、复制或复杂度/长度恶化会失败。改动长行时需降到行宽限制内，不能通过重新生成基线通过检查。`prune` 只移除已解决项、缩减出现次数和降低指标上限。工具下载、配置、类型加载和报告解析失败都会返回失败。规则细节与验证见 [Go 代码质量](docs/verification/go-quality.md)。

集成测试会运行迁移并写入诊断作业，不能指向生产数据库。验证重复迁移、实际执行、提交前隔离、错误/panic 回滚、入队失败、ORM 写入失败，以及 Worker 重复执行的幂等性。普通 `go test` 未提供 TEST_DATABASE_URL 时跳过该集成测试。诊断记录保留用于检查，业务历史清理尚未实现。

</details>

<details>
<summary>历史验证记录与环境限制</summary>

以下为早期版本的验证范围，具体版本和当前配置请参照各模块文档。

**2026-11-04**　团队画布已接入节点锁多人协作，个人空间保留整图租约，积分继续影子模式。升级需应用 Goose 00046、重启 API，并启动 Centrifugo。本地执行 `make realtime-local`，停止执行 `make realtime-stop`，隔离库验收执行 `make test-canvas-collaboration`。Compose 已包含固定版本实时服务。配置、权限、恢复和部署范围见[团队画布协作](docs/team-canvas-collaboration.md)，验证结果见[共享光标验收](docs/verification/team-canvas-cursors.md)。

**2026-10-22**　已验证前端生产构建、类型检查、Vitest、Go 单元测试、PostgreSQL 14.15 隔离库迁移、重复迁移、River 实际执行及回滚测试。Go API 与网页同域代理均返回 ready。此前生产 Node 服务已验证工作台 SSR。账户接入后工作台需登录。浏览器验证了提示词展开/收起共享内容、拖线到空白创建视频及连线（2 节点/1 边）、390px 宽度面板无页面横向溢出，未记录到页面异常。Compose 配置通过静态校验。

GORM 迁移另行通过既有库与全新库验证：提交前隔离、回调错误/panic、入队失败、ORM 写入失败均不会留下半完成的业务记录/作业，Worker 重试不改写首次完成时间。全新库集成测试通过 race 检查，旧记录逐条比对保留。已重启后端并重新执行 smoke 与同域健康检查。详见 [验证记录](docs/engineering-validation.md)。

该轮验证时本机 Docker 引擎未运行，未执行 Docker 镜像构建和 PostgreSQL 17 容器部署验收。Nitro 当前锁定 beta 版本，构建有第三方 use-client 指令警告。需结合生产 SSR 与浏览器检查，不能把构建通过等同于全功能验收。

账户模块当时通过 Go race/单元与独立库集成测试、生产 Node SSR 权限检查和浏览器创建/设置密码/登录流程验证。账户模块实现、初始化方式、SMTP 环境配置和验收范围见 [账户与权限](docs/accounts-and-permissions.md)。SMTP 后台配置界面、公开注册与独立邮箱验证尚未交付。没有创建默认管理员。

</details>

## 许可证

OpenGenCanvas 自有项目代码采用 [MIT 许可证](LICENSE)。允许商用和闭源修改，分发时请保留版权及许可声明。

项目包含 Agent 创作技能、参考文件和配套封面。第三方技能、素材与依赖保留各自的许可条件。使用或分发前请查阅[第三方声明](THIRD_PARTY_NOTICES.md)和[技能来源](docs/creative-skills.md)。
