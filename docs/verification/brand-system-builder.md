# 完整品牌识别系统构建器接入

2026-11-13，新增 `brand-system-builder` 到 OpenGenCanvas 网页端技能目录，显示名称“完整品牌识别系统构建器”。
来源为 Amir Mushich / amirmushichge/brand-system-skill v0.2.0-alpha，固定修订
`30f6084ddf6adf4173cf882fce266015f8872c17`，采用 CC BY 4.0。
该来源与 Rohan 的 Lovart 广场条目不同。

## 改动范围

- 新增中文运行入口，保留上游完整 SKILL、BENCHMARK 与 LICENSE 原始字节，包内 SOURCE.json 记录哈希。
- 新入口映射现有模型、媒体、画布、会话保存和资源读取工具；原平台阶段确认按已有用户授权及原生审批执行。
- 目录新增一项，网页端启用数从 166 变为 167；原 175 项国内包的 provenance 清单不变。
- 不新增 UI 控件、数据库字段或权限规则，不重新启用已退役的包装技能，不覆盖已有未提交修改。

## 验证与生效

已完成：

- skill-creator 的 quick_validate.py 通过；中文入口的相对资源链接及来源清单核对通过。
- 三份上游文件与既有固定修订清单的 SHA-256 一致，随冻结包读取后再次核对一致。
- 定向 Go 测试通过：新技能可选及分类、完整冻结来源、167 项注册解析与旧 revision 拒绝、原国内资源完整性、退役/停用入口、冻结文件读取、路径拒绝及 Unicode 分页。
- `go build -o /tmp/opengencanvas-brand-system-builder ./cmd/opengencanvas` 通过。
- 修改文件的 Oxfmt / gofmt 及差异空白检查通过；未格式化上游原文。

本次只增加技能内容与目录项，未更改持久化或权限实现，因此未重复数据库集成验收。
首次接入时未进行浏览器路由验收或服务重启。后续按用户明确要求完成以下本地部署与网页验证；仍未进行真实供应商出图及完整品牌审美验收。
Go 注册表为嵌入式资源，源码更新需重新构建和重启服务后才对新任务生效；历史任务仍读取原冻结包。

## 本地服务与网页验收（2026-11-13）

- 重新构建 `.runtime/opengencanvas-brand-system-builder`，确认没有 queued/running Agent 任务及 running River 作业后，优雅停止旧服务，沿用原进程配置启动新服务。
- 服务继续监听 `127.0.0.1:8088`，`/api/v1/system/status` 返回 200、`ready`；网页 `127.0.0.1:3030` 的代理健康接口同样正常。
- 通过正式登录页进入工作台，在技能选择器中搜索“完整品牌识别系统构建器”，并选择“电商”分类；结果显示 `/brand-system-builder`。
- 点击该条目后弹层关闭，输入框出现技能标签，选择按钮的可访问名称更新为“选择技能，当前为完整品牌识别系统构建器”。
- 未发送创作要求、创建生成任务或进行付费生成。截图保存在忽略的 `.runtime/brand-system-builder-catalog.png` 与 `.runtime/brand-system-builder-selected.png`。
