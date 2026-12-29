# 数据库连接、持续集成、后台进程与监控

默认入口仍为 `serve`。可先合入代码并使用原来的部署方式，再按容量和运维需要选择拆分。本文记录 2026-12-28 本地复现、验证命令与启用条件。

## 1. 连接池和事务

在隔离数据库占满 12 个连接后，事务内调用 `generation.Get` 会再次申请连接。本地复现中等待计数增加 1，约 300 ms 后命中测试超时。同一事务调用 `GetTx` 能返回任务不存在的业务结果。Agent 的媒体等待、单次结果查询、复核、外部执行和后续生成现在沿用已有事务中的作用域检查。事务外查询仍由 `Get` 自己管理事务。

[饱和回归](../../apps/server/internal/agent/media_pool_test.go)将连接上限固定为 2，预占一个连接，另一个在事务中进入真实的媒体等待逻辑。断言业务错误准确且连接等待计数不增加。这个测试覆盖连接耗尽时的行为，不能推导生产吞吐量。

| 变量 | 缺省值 | 作用 |
| --- | --- | --- |
| `DB_MAX_OPEN` | 12 | 每个 Go 进程的主查询池上限，迁移至少需要 2 |
| `DB_MAX_IDLE` | 4 | 留空时自动取 4 与连接上限中的较小值，显式指定时须在 0 和上限之间 |
| `DB_MAX_IDLE_TIME` | 5m | 空闲连接回收时间 |
| `DB_MAX_LIFETIME` | 0 | 连接最大寿命，0 表示不设时限 |

时间使用 Go duration 格式。各角色启动时读取平台任务策略。每个启用的 River 队列先分配 1 个消费者，再在连接上限减 1 的总预算内轮流分给媒体和 Agent 主队列，剩余名额给辅助队列。默认合并进程分配图片 4、Agent 4、对账 1、标题 1、诊断 1。队列最低消费数无法满足预算时会打印警告，数据库仍由连接池限制并发。消费名额并不预占或独占连接。

拆分后 4 个进程各 12 个查询连接，另有 3 个消费进程各至多 1 个 River LISTEN 连接、系统任务主进程 1 个专用连接。单副本常驻预算合计 52，还需为迁移、管理命令、选主候选、Agent 记忆、Centrifugo、其他客户端和滚动升级留余量。扩容前检查 PostgreSQL 实际连接限额与等待指标。

## 2. 持续集成

[Infrastructure 工作流](../../.github/workflows/infrastructure.yml)在 PR、主分支推送、v 开头的版本标签、手工触发及每日 UTC 19:17 运行。前后台执行格式、lint、类型检查、测试和构建。Go 质量、契约与 Agent 核心验收继续使用仓库已有工作流。浏览器回归在定时、版本标签和手工运行时启用。

普通 `go test` 缺少数据库变量时可能跳过集成用例。[必跑清单](../../tests/integration/test-infrastructure.py)使用 Go JSON 事件逐项检查测试真的存在、通过且子用例没有跳过。只接受本机管理连接，每组创建独立的随机数据库，完成后删除该组测试库。使用专用测试集群、pgvector、psql 和 FFmpeg。不要传入业务库地址。

```sh
# CI_DATABASE_URL 指向有创建测试库权限的本机 PostgreSQL 管理库
make test-infrastructure
# 核心验收需要本机的技能沙箱镜像
make skill-sandbox
DATABASE_URL="$CI_DATABASE_URL" python3 tests/integration/test-agent-harness.py --core
# 需要 Playwright 和 Chrome 或 Chromium，临时使用 3038 和 18191
DATABASE_URL="$CI_DATABASE_URL" python3 tests/integration/test-agent-harness.py --mixed-browser
```

本次浏览器回归修正了一处过期假设。模型的精简回执不再提供提示词，测试按提交顺序和已保存的画布节点选择参考图，并在最终结果核对实际素材 ID。明确指定场景在视频生成中刷新，继续使用第二张图。询问场景在等待回答时刷新，恢复同一问题并使用第一张图。两例分别验证异常上报返回 204、无页面来源头、仅包含应用名和类别，同时比对发送请求的追踪 ID 与真实 River 首个任务元数据。

## 3. 启动和回退

| 角色 | 职责 |
| --- | --- |
| `serve` | 默认入口，提供业务 HTTP 并运行全部消费者与维护任务 |
| `api` | 业务 HTTP 和事务入队，不启动 River 消费者 |
| `worker-media` | 消费 `images`、`image-reconcile` |
| `worker-agent` | 消费 `agents`、`agent-titles`，要求有效的 `AGENT_RUNTIME_PATH` |
| `worker-system` | 消费 `default`，维护支付轮询、对账及上游回执 |

各角色共享同一数据库、密钥和媒体存储。Compose 使用同一项目的媒体卷。跨主机部署先提供各进程都能访问的存储。API 和 Agent Worker 需要相同的运行时版本。启用沙箱类能力仍需在执行节点独立配置对应运行环境。

维护任务使用 PostgreSQL 会话级咨询锁。候选进程约每 5 秒重试，失去数据库连接后停止本地调度。需要支持会话锁的连接，不能通过事务级连接复用代理持有该锁。外部操作仍需保留幂等和对账机制。SIGTERM 后停止领取新任务，最多等待 20 秒，再请求取消并等待 5 秒。

```sh
# 在同一个 Compose 项目中选择一种启动方式
make compose-split
# 或连同监控栈启动
make compose-observed
# 运行数据库和 River 诊断
docker compose exec server opengencanvas smoke
```

切回默认合并部署时先对正在使用的模式执行 `make compose-split-down` 或 `make compose-observed-down`，随后运行 `make compose-up`。该操作会短暂停服并保留数据卷。保持原 Compose 项目名和数据库配置。只重启默认服务会遗留拆分进程，增加消费者数量。

## 4. 可观测性

直接运行时通过 `METRICS_ADDR` 启用单独监听地址，每个进程使用不同端口。Compose 内部使用 9091，未向宿主机发布。该端口提供 `GET /readyz` 和 `GET /metrics`，只供受信网络访问。业务网关只连接 8080。单独设置 `OTEL_EXPORTER_OTLP_ENDPOINT` 时使用 OTLP HTTP 基础地址，程序追加日志与追踪路径，留空时关闭远程导出。

- HTTP 响应携带 `X-Trace-ID` 和 `X-Request-ID`。River 在元数据中传递 W3C traceparent，任务参数和幂等键保持不变。HTTP 记录路由模板，未匹配路径合并为 unmatched。远程导出限于埋点产生的结构化事件。
- 前后台已登录页面按标签页每 30 秒最多上报一次异常，仅传应用名与错误类别。上报端点要求同源请求头和会话，限制请求体大小，拒绝额外字段。这里提供异常趋势，不收集堆栈、提示词和页面地址。
- 只有合并进程和系统 Worker 查询全局积压。统计已到期任务、实时协作发件箱及待确认扣费。查询超时会单独报错，避免显示为零。多副本按队列取最大值。
- [Grafana](http://127.0.0.1:3032/d/ogc-infrastructure) 的初始账号为 admin，独立密码由 `make env` 写入本地 .env 中的 `GRAFANA_ADMIN_PASSWORD`。从运行概览定位指标，在 Explore 通过 Loki 查询日志、通过 Jaeger 搜索追踪 ID。Jaeger 在内存中暂存最多 20000 条追踪，进程重启会丢失，Prometheus 保留 14 天指标。部署前按容量配置日志留存和数据备份。
- [Prometheus](http://127.0.0.1:9090/alerts) 的[告警规则](../../deploy/monitoring/alerts.yml)自动向[本机 Alertmanager](http://127.0.0.1:9093)投递。默认仅本机查看。需要通知值班人员时，复制 `deploy/monitoring/alertmanager.yml` 到未跟踪目录，在接收器中配置组织认可的通知渠道，通过 `ALERTMANAGER_CONFIG` 指向该文件并重建 Alertmanager。不要把通知地址或令牌写进仓库。生产阈值需根据真实流量调整。

`make check-monitoring` 检查 Compose、Prometheus、Alertmanager 和 Collector，并用时间序列测试触发与恢复。`make test-monitoring` 创建独立随机命名的监控项目，使用临时卷、随机回环端口和模拟数据，验证仪表盘、指标、日志、追踪和服务缺失告警，结束后清理该测试项目。

## 本次验收范围

| 层次 | 本地结果 |
| --- | --- |
| 静态检查 | 前端格式、lint、类型、契约生成一致性，Go 格式、可读性与 vet 通过，未扩大历史基线 |
| 构建 | pnpm build 和 Go 命令构建通过 |
| 隔离 PostgreSQL 和真实 River | PostgreSQL 14.15 配合 pgvector，11 组必跑套件分批通过。覆盖角色、池耗尽、图片参数、队列回滚、账户、画布协作、图片生成、积分、资源隔离、Agent 媒体和扣费执行。画布覆盖原子回滚、幂等重放和编辑代次 |
| 多进程 | 真实二进制验证 API 不消费、五个队列分派、系统主进程接管、诊断、指标和优雅退出，合并模式 smoke 通过 |
| Agent 与生成 | 模拟上游。核心代码、图片及四个视频状态验收通过。真实 Chrome 覆盖明确指定和交互选图、刷新恢复、画布保存与幂等重放，每例提交两张图和一个视频。回执位于本机 .runtime/agent-harness 下 |
| 独立监控栈 | 12 条告警规则通过配置校验。实际容器内经 Grafana 读到指标、日志和追踪，Alertmanager 收到四类进程缺失告警 |
| 未启用 | 未替换当前运行实例，未在目标环境切换拓扑、执行远端 Actions 或配置分支保护。未调用付费供应商，未向外部渠道发送告警 |
