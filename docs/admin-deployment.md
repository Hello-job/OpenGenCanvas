# 管理端构建与部署

当前实现、验收范围和百万分之一积分升级步骤见[模型与经营核对](verification/model-commerce.md)。迁移 104 及更早的对照记录保留当时口径。

管理端源码位于 `apps/admin`，用户端位于 `apps/web`。两者使用独立的 Start 路由树、依赖清单、构建产物和 Node 进程，共用同一个 Go 服务、PostgreSQL 与 API 契约。后台业务规则、密钥、权限、配置版本和保存事务仍由 Go 维护。

## OpenGenCanvas 命名升级

文档里的命令、路径和示例库名已统一为当前名称。早期验收记录沿用当时的测试结果，原始日志、备份、实际库名和本地二进制文件可能仍用旧名。

已有部署先备份数据库、媒体卷、`.env` 和主密钥，等执行中的任务完成后再停旧服务。不要执行 `down -v`。

1. Compose 新安装默认使用 `opengencanvas`。原地升级时，先用 `docker compose ls` 核对原项目名，在 `.env` 设置 `COMPOSE_PROJECT_NAME` 为该值，`POSTGRES_USER` 和 `POSTGRES_DB` 分别填原数据库角色和库名。保留原密码。用 `docker compose config --volumes` 和 `docker volume ls` 核对数据库、媒体和可选网关卷。自定义卷映射沿用原配置。本地开发保留原 `DATABASE_URL` 和 `.runtime/postgres`。
2. 更新脚本与外部客户端使用的命令、环境变量和请求头。服务端为 `opengencanvas`，CLI 为 `opengencanvas-agent`。静态资源使用 `OPENGENCANVAS_STATIC_OSS_ORIGIN`、`OPENGENCANVAS_STATIC_OSS_PREFIX`，原有对象路径可以继续使用。CLI 使用 `OPENGENCANVAS_URL` 和 `OPENGENCANVAS_AGENT_CONFIG_DIR`，可指向原私有凭据目录。HTTP 客户端按 [OpenAPI](../packages/contracts/openapi.yaml) 更新 `X-OpenGenCanvas-*` 请求头。
3. 统一更新前台、管理端、API、Worker、Agent runtime 和实时协作代理。Compose 执行 `docker compose up --build -d`，本地开发执行 `pnpm install --frozen-lockfile`、`make build`、`make migrate` 后重启服务。迁移 00167 原地重命名 Agent 记忆表及索引。新 Worker 可处理升级前排队的任务。使用本地沙箱时重新构建镜像，或通过已有的 `SKILL_SANDBOX_IMAGE` 和 `STUDIO_SANDBOX_IMAGE` 指定原标签。
4. 浏览器刷新并重新登录，尽量保留原标签页以恢复会话草稿。同一来源的偏好和待确认请求会迁移，画布和工作室草稿在首次打开时复制。运行 `docker compose exec server opengencanvas smoke` 或 `make smoke` 核对队列，再核对原账户的画布及素材。

### 2026-12-28 本地验收

- 静态检查通过工作区类型检查、OpenAPI 契约检查、前端 lint 和 `go vet`。Go 可读性检查在改名前后均报 4 项，位于 `media.go` 和 `image_parameters_integration_test.go`。
- 构建覆盖 Web、管理端、Agent 和场景运行时、Go 服务与 CLI。沙箱使用本机已有镜像的新标签。
- 在隔离 PostgreSQL 上，`TestMemoryNamespaceUpgrade` 验证从 166 升级、回退、再次迁移并核对向量和索引。正式 `serve` 入口的 River Worker 完成升级前入队的诊断任务和新 `smoke` 任务。Agent 核心回归、`TestOpenGenCanvasSkillBrandHTTP`、`TestAgentIntegration`、`TestCanvasCollaborationIntegration` 和 CLI 连接器测试通过。生成使用模拟上游。
- Chrome 通过本地登录页进入工作台和管理端，核对新请求头与会话 Cookie。预置旧偏好、画布草稿、工作室草稿及待处理请求后刷新，确认能读取，删除后再次刷新未恢复已删记录。未调用付费供应商，未切换现有部署。

## 入口和资源归属

| 入口 | 路径 | 服务 |
| --- | --- | --- |
| 前台 `PUBLIC_URL`（本地 3030） | `/api/*`、`/.well-known/*` | Go |
| 前台 `PUBLIC_URL` | 其他路径 | web，包含登录与账户；不代理后台 |
| 后台 `ADMIN_PUBLIC_URL`（本地 3031） | `/api/*` | Go |
| 后台 `ADMIN_PUBLIC_URL` | `/admin/*` | admin 页面、资源与服务端函数 |

后台内部使用 pathless `_admin` 父路由与 `/admin/` base，所有业务页面继续受父路由管理员检查保护。Start 请求中间件保留 HTTP 403、账户服务失败 503 和 `private, no-store`；Go 管理 API 继续独立验证会话、角色、Origin 与 `X-OpenGenCanvas-Request`。未登录访问后台转到 web 登录，登录后返回原后台路径。运行 `make dev`、`pnpm dev` 或 `pnpm dev:admin` 时，终端的「管理后台」一行显示访问地址。前台个人菜单不提供后台入口，后台侧栏底部只提供折叠开关。

共享登录使用原有 host-only、HttpOnly、SameSite=Lax、Path=/ Cookie，Cookie 不按端口隔离；没有增加宽泛 Domain 或浏览器令牌缓存。两个入口必须使用相同协议与主机（不要混用 localhost 和 127.0.0.1）。Go 只额外信任明确配置的后台来源，不接受其他端口、通配来源或缺失来源；没有开放 CORS。跨域名部署不在本合同内，配置会拒绝不同主机或协议。

未登录后台跳转前台登录；`returnTo` 仍只接受已知相对业务路径，登录后根据固定部署配置转回后台来源，不接受任意外部 URL。会话过期、自身权限变更后的重新登录、错误页返回工作台及账户链接使用相同入口配置。登录仍由前台提供；登录完成后的后台页面与 API 不依赖前台进程。

## 本地开发

```sh
make api
make dev
```

`make dev` 同时启动 web（127.0.0.1:3030）和 admin（127.0.0.1:3031）。浏览器分别访问 `http://127.0.0.1:3030` 与 `http://127.0.0.1:3031/admin/`。两端各自代理 Go API，后台 HMR 也直连 3031。可分别运行 `make dev-web`、`make dev-admin`。旧的 3030 `/admin/*` 不再承载后台。

| 配置 | 默认值 | 使用方 / 生效方式 |
| --- | --- | --- |
| `PUBLIC_URL` | `http://127.0.0.1:3030` | 前台/登录入口；Go 启动、前端启动或构建时读取 |
| `ADMIN_PUBLIC_URL` | 示例与 Compose 为 `http://127.0.0.1:3031` | 后台入口；Go 启动校验完整 HTTP(S) 来源并检查同协议同主机，前端启动或构建时读取。Go 未配置时不增加可信来源 |
| `API_PROXY_TARGET` | `http://127.0.0.1:8088` | 前后台各自开发 API 代理，启动时读取 |
| `API_INTERNAL_URL` | `http://127.0.0.1:8088` | 两端 SSR 读取 Go 会话，进程环境配置 |
| `WEB_PORT` / `ADMIN_PORT` | `3030` / `3031` | Compose 网关宿主机监听端口；修改时同步对应 PUBLIC_URL |
| `HOST` / `PORT` | 镜像内 `0.0.0.0:3000` | 各自生产 Node 服务的监听地址 |

已有本地 `.env` 需增加 `ADMIN_PUBLIC_URL=http://127.0.0.1:3031` 并重启 Go。前端只将两个公开入口编译为跳转配置；更改入口后需要重新构建前后台。API 凭据等其他环境值不会注入浏览器。

这些变量均为部署配置，不在后台表单中保存。

## 独立构建与发布

```sh
pnpm build:web
pnpm build:admin
# 在对应应用目录运行 pnpm start
```

每个应用产物均为自己的 `.output`，运行时不读取另一应用的源码或产物。共享包 `packages/ui`、`packages/client` 与 `packages/contracts` 在各应用构建时按引用打包；共享包没有独立常驻服务。

```sh
# 首次采用拆分：更新网关，部署所有必要服务
make compose-up

# 后续仅发布后台，不重建或重启 web / Go / PostgreSQL
docker compose up -d --build --no-deps admin
```

`apps/admin/Dockerfile` 和 `apps/web/Dockerfile` 各自复制本应用与共享包，执行锁文件安装和独立构建。网关配置位于 `deploy/Caddyfile`，容器 :80 对应前台、:81 对应后台，后台根地址跳转 `/admin/`；两个入口的 `/api/*` 均直达 Go。不得剥离 `/admin` 前缀；Vite 与 Nitro 均配置此 base。回滚时回滚对应应用镜像；如果共享 API 合同发生变化，仍须协调 Go 版本。

共享主题位于 `packages/ui/src/styles/theme.css`；React Flow 样式仅在 web 引入。共享品牌、头像、模型图标的源文件位于 `packages/ui/public`，开发/构建前合并到各应用被忽略的 `.public`，由 Vite 开发服务和 Nitro 生产服务分别提供。组件来源与本地改动见 UI 组件记录。

## 检查入口

根目录 format、lint、typecheck、test、build 与 `pnpm check` 均覆盖 admin。后台专用测试位于 `apps/admin/tests`；现有共享控件和请求逻辑测试仍在 `apps/web/tests`，使用真实共享包导入。路由生成文件在开发/构建时生成，不手工编辑或提交。

拆分验收包括两端生产构建、后台独立 Docker 镜像、实际 Caddy 转发、登录返回路径、全部后台页面、资源加载、管理员读写、普通用户拒绝和过期版本冲突。不会因保存配置、启用模型或连接读取自动创建生成任务。

## 独立端口验收

见 [独立访问地址验收](verification/admin-independent-origin.md)。本轮更改部署文件但没有发布线上环境。

## New API 与测试充值

### 模型网关与业务上架

当前部署请按[一次性升级与复核](channel-offers.md#一次性升级与复核)演练并迁移至 00162。网关启用后还需在业务侧明确上架。

Go 服务需要 PostgreSQL 和稳定的 `MODEL_ENCRYPTION_KEY`。不使用 New API 时，所有 `NEW_API_*` 设置均可留空。Compose 默认不启动它。

在 `/admin/providers` 新建平台渠道，填写名称、接口前缀、密钥、超时与并发。密钥和自定义请求头加密保存在 `provider_connections`。更换地址时重新提交凭据。修改须携带当前版本，409 后重新读取。保存、只读测试、真实生成分别进行。停用连接阻止新请求，已接单任务继续读取冻结配置。

同一连接可以分别添加聊天和媒体型号。自研服务填写实际上游 ID，并选择已兼容的协议和真实能力。聊天支持 Chat Completions 和 Gemini 原生协议。自定义媒体可选声明式协议或已有执行器。图片也可选择 `chat-image`，以非流式 Chat Completions 传文本提示并接收单张图片，暂不接受参考图和额外规格。其他内置模板沿用各自执行器。发现只读取候选。管理员可通过 `POST /api/v1/admin/connections/{id}/import` 携带连接版本和 1 至 100 个完整的停用模型草稿一次导入，任一项无效即整体回滚。检查规格、发布售价并启用后再试生成。不会定时同步或自动改价。

可选渠道预设由部署方通过 `MODEL_CHANNEL_PRESETS_FILE` 指向无密钥的 JSON 数组，例如 `[{"id":"team-media","name":"团队媒体","kind":"gateway","provider":"apimart","baseUrl":"https://relay.example/v1"}]`。重启后读取。普通自定义地址需公网 HTTPS，执行时复核 DNS、实际连接 IP 并禁用代理及重定向。

### 可选 New API

可按上述步骤添加多套独立服务，每套使用各自地址与令牌。若需补录消费日志，在对应连接启用 `newApiReceipts`（默认关闭，接口前缀必须以 `/v1` 结尾），并在上游启用消费日志。聊天和聊天出图按冻结渠道、原模型和请求编号核对，补录不会重发生成。没有回执或超出上游日志窗口时，按实扣换算的订单需人工核对。普通交付固定价和免费订单可在交付后结算，迟到的供应商证据单独补录。

本机可用 `make new-api-up` 启动可选 Compose 服务，单独使用卷 `new-api-data`。先生成并保留随机 `NEW_API_SESSION_SECRET`，在 `http://127.0.0.1:3033` 初始化控制台并创建普通渠道令牌。仅需一个内网目标时，主机 Go 可设置 `NEW_API_BASE_URL=http://127.0.0.1:3033`，Compose Go 可设置 `NEW_API_COMPOSE_BASE_URL=http://new-api:3000`。重启后在后台填写精确对应的 `/v1` 地址与渠道令牌。这个部署例外只允许回环地址或内置服务名，其他实例使用公网 HTTPS。历史任务仍依赖此目标时需保持可达。

默认镜像锁定到上游 v1.0.0-rc.52 的发布摘要。可选任务估价需运行 `deploy/new-api/build.sh`，设置 `NEW_API_IMAGE=opengencanvas-new-api:v1.0.0-rc.52-1` 后重启。构建脚本校验源码摘要、应用补丁并保留许可证及 NOTICE。见[上游版本与源码](https://github.com/QuantumNous/new-api/releases/tag/v1.0.0-rc.52)和[本地变更](../deploy/new-api/task-quote.patch)。管理员在 `POST /api/v1/admin/connections/{id}/tasks/{plugin}/estimate` 提交插件参数，读取该渠道预计额度和单位，仅供参考。上游未安装报价接口时返回错误。

### 升级与售价

从 00160 升级时，按[一次性升级与复核](channel-offers.md#一次性升级与复核)切换。若仍在 00094，先使用 `scripts/model-channel-preflight.sql` 在对应版本的备份副本上检查历史配置、在途任务和未结订单。该脚本仅适用于 00094。

切换前处理完依赖旧环境令牌的任务和回执，暂停接单和 Worker，备份数据库及原加密密钥。迁移到 00161 后，按复核清单补充渠道密钥、核对成本和启用状态。同步更新后台、Web、API 与 Worker。启动服务不会自动导入环境令牌，旧模型管理接口已移除。

回退前停止写入。若新版未产生业务数据，可恢复已验证的一致备份和旧程序。出现新订单、余额变动或交付后，应先对账、保全新增数据，优先向前修复。

隔离 PostgreSQL 验收可在 `apps/server` 运行 `go test ./internal/database -run '^TestChannelUpgradeFrom94$' -count=1`。单独设置 `CHANNEL_UPGRADE_TEST_DATABASE_URL` 指向名称以 `opengencanvas_auth_test_` 开头的空测试库。已验证带样本数据的 94 → 104 → 94 → 104、只读报告、旧回执归属和加密任务快照保留，未在生产库执行。

新部署直接用后台。仅在重建旧测试夹具时显式执行 `opengencanvas import-legacy-gateway`。它读取旧的地址和令牌，配置预占金额时还可能导入旧目录及售价。正常服务发现与估价均按已保存的渠道 ID 执行。

在「模型上架与定价」配置用户价格。前台模型可统一定价或沿用所选渠道价。旧账单价目仍可选择固定积分、免费、按账单换算或改用平台价格档位。固定价按次或每张图片计价，新单精确到百万分之一积分。按旧网关费用换算须保留回执读取和有效的全局汇率、积分兑换价、加价比例。关闭读取前应先改用独立售价。已接受订单遵循原价格快照。供应商网关额度和平台实扣分别核对。

### 本机测试充值

先启动本机 PostgreSQL，再运行 `make recharge-sandbox`。脚本创建或复用独立数据库 `opengencanvas_recharge_test` 并应用 Goose 迁移。测试前台位于 `http://localhost:3049/credits`，测试后端监听 `127.0.0.1:8099`。新库测试账号为 `checkout@example.test`，密码保存在权限为 0600 的 `.runtime/recharge-sandbox/password`。关闭前台进程时脚本同时关闭测试 API。

选择个人或团队空间，点击“测试充值”，确认后查看积分余额与流水。模拟商品为 1 元对应 100 积分，仅在测试环境生效。下单时服务器固定金额与积分数，订单保持待支付，确认后在同一事务入账。对同一用户重放下单请求得到原订单，重复确认返回原流水。测试支付接口只在显式启用 `OPENGENCANVAS_TEST_RECHARGE=true` 且实际数据库名称为专用测试库或自动化隔离库时注册。正式渠道尚未选择。

运行 `make gateway-sandbox` 可同时启动积分前台、测试管理后台（`http://localhost:3050/admin/providers`）和独立网关。测试后台的「渠道」列出测试网关 3048。此模式需要本机 Docker 及已经构建的 New API 镜像。它在 3048 上启动独立测试网关，供应商是容器内的提供固定文本和 128 × 128 PNG 色卡。默认按网关费用换算时，测试图片每张预授权 10 积分，网关价格为 0.005 测试美元，按测试换算规则得到 4.2 积分，按媒体整积分规则实扣 5 积分。测试平台的普通 Agent 使用该网关，测试充值和钱包仍在 3049。新测试库的单次预授权为 1.250 积分，网关每次计量 0.001 美元，按测试换算规则实扣 0.840 积分。网关数据保存在独立卷 `opengencanvas-recharge-gateway-data`，可用 `docker stop opengencanvas-recharge-gateway` 单独停止。

### 已验证范围

- 使用独立容器、Vidu 插件和无效供应商地址验证目录和报价。测试渠道设置固定单价，4 秒与 8 秒均返回 125000 网关额度，单位基数 500000，两次查询前后任务数、已用额度、账户余额均一致。只在网关发布按时长和分辨率计量的测试规则后，4 秒 720p、8 秒 720p、4 秒 1080p 分别返回 400000、800000、800000，任务数和余额仍一致。参考素材、有声音轨及最终扣费需按实际渠道验收。
- 本机浏览器通过登录后的积分页面确认测试支付，重复确认得到同一流水。真实 PostgreSQL 针对个人和团队空间验证越权拒绝、跨钱包订单冲突、并发确认及团队池入账。
- 在隔离的原生 New API 容器和模拟供应商上通过普通 Agent 验收：测试充值 100 积分，网关回执 500 quota，用户实扣 0.840 积分、剩余 99.160、冻结清零；重放同一请求后供应商仍只收到一次。隔离数据库另验收回执延迟后补扣一次、目录移除和余额不足。
- 浏览器在测试画布的图片节点点击生成，原生 New API 调用模拟供应商。素材正常归档，刷新后仍可读，重放原请求供应商仅收到一次提交。另在隔离 PostgreSQL 延迟返回网关消费日志，图片先归档，10 积分继续冻结；原回执可读后定时任务实扣 5 积分、释放 5 积分，生成提交仍只有一次。
- 隔离后台在移动宽度 390px 验证了模型定价入口及持久化，测试钱包充值 100 积分后，画布按发布的 6 积分/张显示和结算，冻结归零，重放只产生一次模拟供应商调用。独立 PostgreSQL 验证了普通用户禁止改价、过期版本返回冲突、旧任务按原价结算，以及固定、免费和切回网关定价。
- 主环境流量切换、真实供应商付费核对、按到期顺序冻结和退款恢复原批次仍待验收。已有任务的历史流水和待核对订单继续保留。
