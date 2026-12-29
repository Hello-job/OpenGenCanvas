# Packaging Product Visuals 接入验收

2026-11-13，新增独立技能 `packaging-product-visuals`，网页名称“包装产品视觉”，分类“品牌包装”。

## 来源与实现

- [上游项目](https://github.com/feariangod/packaging-product-visuals)，v0.2.0，Apache-2.0；GitHub 当前 main 核对为 `cfded275a6f6b33c6c47b84eb90226acc07c1ee6`。
- 复用已有研究副本，逐文件按该修订 Git tree 的 blob SHA 核验原始字节；13 份安装包文件及许可证全部一致。原包保留在 `apps/server/internal/agent/skills/packaging-product-visuals/upstream`，本地 `SOURCE.json` 记录 SHA-256。
- 新增中文入口，将原流程接入现有问题卡、媒体模型、审批、会话文件、画布保存及离线工具。前后台共用注册表，启用数 167 → 168。未修改已有原包、持久化、权限、API 或前端组件；退役包装入口保持退役。
- 上游脚本原样随冻结包分发；只在实际需要并满足能力条件时经现有隔离执行工具运行。不新增外部服务、联网字体下载或自动收费重试。

## 静态与构建检查

- skill-creator `quick_validate.py` 通过；中文入口全部相对文件链接有效。
- 上游两份 Python 脚本的 `--help` 启动检查通过；本轮未验证母版打包或审阅页生成的完整业务场景。
- Oxfmt（本地入口、来源清单、目录）、gofmt 和本次差异空白检查通过，未格式化上游原文件。
- 固定 golangci-lint v2.13.2 检查 skills 包：6 项既有行宽问题均在原基线中，无新增问题，未扩大基线。
- 定向 Go 测试通过：新技能可选择、品牌包装分类、完整冻结原包与许可证哈希、168 项目录解析与旧 revision 拒绝、旧技能退役和桌面专属入口停用。

```sh
cd apps/server
go test ./internal/agent/skills \
  -run 'Test(PackagingProductVisualsFrozenSources|ReviewedCatalogResolution|OldCatalogIsRetired|WebCatalogExcludesClientWorkflows)$' \
  -count=1
go build -o ../../.runtime/opengencanvas-packaging-product-visuals ./cmd/opengencanvas
```

## 本地运行与浏览器

- 在确认无 queued/running Agent 任务及 running River 作业后，沿用原服务环境配置优雅重启本地 Go 服务，监听 `127.0.0.1:8088`。
- 网页代理 `http://127.0.0.1:3030/api/v1/system/status` 返回 `ready`。
- 使用已登录的正式工作台路由，打开技能库，切换“品牌包装”，搜索 `Packaging Product Visuals`，显示唯一对应结果及 `/packaging-product-visuals`。
- 点击条目后弹层关闭，输入框出现“包装产品视觉”技能标签；按钮可访问名称变为“选择技能，当前为包装产品视觉”。未发送创作消息或触发生成。

本次只新增技能包与目录，未修改持久化和权限实现，未重复数据库/队列集成回归或前端构建。
未进行真实供应商付费出图、完整包装审美评估、隔离脚本端到端执行或可编辑母版验收。
新任务使用新增冻结包，历史运行继续读取原版本。
