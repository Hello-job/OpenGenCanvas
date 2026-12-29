# 代码成果验收：第一批

2026-11-17。对应 [Harness 计划](agent-harness-completion-plan.md)第一批代码文件闭环。保留 Pi、Go、River、PostgreSQL、原计费和画布保存边界。

## 使用与范围

普通 Agent 接受接口 `POST /api/v1/agent/runs` 新增可选字段：

```json
{
  "codeRequirement": {
    "path": "result.txt",
    "byteLength": 25,
    "noTrailingNewline": true
  }
}
```

这只是原请求的新增字段，仍需原有 requestId、modelId、modelRevision、text 等参数。字段与输入一起参与幂等摘要；同一 requestId 修改要求返回 409。HTTP 所有权、会话/画布作用域和 CSRF 检查保持有效。

网页聊天没有新增表单，可发送整条独立指令：

```text
文件 result.txt：严格 25 字节，不得追加换行
```

该格式的整个消息必须匹配；可省略“不得追加换行”。路径使用相对文件路径，不允许穿越。引用、附件、代码块和任意长段自然语言不自动提取为强制合同。需要另附具体正文/复杂创作说明的调用方使用结构化 `codeRequirement` 字段。当前不宣称能从任意自然语言完整识别所有验收要求。

首期每个根任务一个文件要求：检查实际字节数及可选末尾 CR/LF，不检查文本语义、视觉质量、图片尺寸、视频时长或输出数量；允许工程包含其他附属文件。没有要求的既有请求继续按原合同执行。导演、Studio、脚本专用入口不接受此字段。

## 执行链路

1. Go 接受请求时校验要求，与 Run、用户消息、事件、积分预算和 River 作业同事务保存；失败整体回滚。
2. `agent_code_requirements` 保存用户/根任务归属、来源消息、来源类型、固定 revision 1 和加密要求。加密执行快照固定要求 ID、摘要、运行协议和修正额度。当前没有原地修改要求的接口；下一轮明确请求建立自己的合同。
3. code 子任务继承相同要求引用，不允许模型选择省略或改写。每段运行独立注入到 system context，压缩摘要及委派 brief 无权放宽它。
4. `code_run` 仍先保存执行回执，再在离线 Docker 运行；成功输出保存后，从实际文件数据计算 SHA-256、字节数和末尾换行检查。执行成功但验收失败时保留文件及失败证据，返回可修正的工具错误。
5. 新协议的 code 角色获得 `code_read_output`：仅能读取自身工程当前成功执行的精确路径，校验 expectedRevision。支持最多 4096 字节的分页读取、base64 和有效 UTF-8 文本；不会开放任意 outputId、联网、媒体生成或父会话工具。
6. `code_publish` 核对当前工程版本、当前要求和实际文件摘要；重复发布复用同一记录。工程更新、要求摘要异常、文件内容异常不能继续使用旧证据。
7. Pi 准备结束时调用内部 `completion_check`。缺少当前版本的合格发布时，Go 持久记录有限修正反馈，Pi 在原模型/工具/时间/积分预算内继续。反馈不是伪造的用户消息，也不授权额外操作。
8. 根任务及 code 终态再次核对发布与验收，原媒体归档、画布保存、子任务终态条件同时保留。成果审阅继续绑定工程版本，并复核验收；人工接受不能改写检查失败。

`agent_deliverable_checks` 保存要求与执行/工程版本、输出 ID、摘要、检查器修订及结果。缺少目标文件记录失败；文件/数据库不可读或证据变化向上传递真实错误，不能当作通过。`codeRequirement` 和 `codeChecks` 通过已有授权 Run detail 返回，生成 TypeScript 契约已同步。

## 配置与兼容

| 项目 | 来源与存储 | 默认/范围 | 生效与消费 | 验证 |
| --- | --- | --- | --- | --- |
| 文件路径 | 用户请求；加密 requirement | 必填，合法相对路径，最多 256 字符 | 接受时固定；执行检查/读取 | 路径越界、读取归属 |
| 字节数 | 用户请求；加密 requirement | 必填，0–33554432 | `len(actualData)`，不信任模型或文件长度元数据 | 26→25 字节场景 |
| 末尾换行 | 用户请求；加密 requirement | 默认 false | true 时拒绝末尾 CR 或 LF | 实际输出检查 |
| 验收协议 | 服务端代码；加密运行快照 | `pi-1.4.0:code-acceptance-v2` | 仅新接受且有要求的通用任务 | 旧运行兼容 |
| 检查器 | 服务端代码；check 回执 | `file-bytes-v1` | 检查证据与发布/结束校验 | 版本、摘要变化 |
| 修正额度 | 接受时固定 `codeRepairLimit=2` | 首次失败后最多两次新的执行；提前结束反馈最多两次，均全树共享 | 同一要求的失败记录/反馈计数；原总体预算仍约束 | 耗尽、重复反馈、未知执行 |

已有成功执行可复用回执；存在该任务树的运行中/未知代码执行时不因换版本再次派发。结果未知保持核对状态。修正不能重置费用预算、权限或替其他付费请求取得授权。

迁移：`00067_agent_code_acceptance.sql`。使用正式 migrate 命令；不得 AutoMigrate。存在要求数据时 Down 明确拒绝，先按部署流程归档。旧快照没有新要求，不追溯补造验收记录；旧 Worker 不认识新协议，会拒绝执行新任务。升级时暂停接收任务、统一更新 API/Worker 和 Node runtime，再恢复入口，不能让旧 Worker 消费新任务。

本次仅在可销毁测试数据库应用迁移，没有迁移或重启当前开发实例。启用前需构建 Agent runtime、执行 `make migrate` 并更新 Go API/Worker；正式使用仍需要已有 Docker 离线运行镜像。

## 定向验证入口

```sh
python3 tests/integration/test-agent-harness.py
# 只跑新代码验收场景
python3 tests/integration/test-agent-harness.py --run '^TestAgentCode'
```

脚本构建 runtime，在独立 `opengencanvas_auth_test_harness_*` 数据库执行正式迁移并最终删除数据库。Go 包串行执行，避免 HTTP Worker 领取仍在手动驱动的其他包夹具作业。不会调用真实模型供应商。

固定用例：`tests/integration/fixtures/agent-harness/exact-file.json`；报告：`.runtime/agent-harness/report.json`。报告保留新任务实际回执和成果引用；测试数据库销毁后这些 ID 仅是本次测试证据，不是线上下载链接。详见[验收记录](verification/agent-code-acceptance.md)。
