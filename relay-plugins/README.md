# OpenGenCanvas 中转站插件

在管理后台打开 **模型管理 → 供应商与模型**。首次接入时，点击右上角的「中转站插件」。已有渠道时，从右上角的「…」菜单选择「中转站插件」。

默认选中推荐的 APIMart。核对域名并粘贴该站的 API Key，新部署点击「验证并上架」即可接入。切换到其他站点时会清空已填写的密钥。点击「查看渠道」可更换密钥、调整能力或停用模型。

![在供应商与模型中选择中转站插件，核对 API 地址，填写密钥并选择是否上架](../docs/readme/relay-plugins.png)

| 内置插件 | 本版预设 | 接口说明 |
| --- | --- | --- |
| [APIMart（推荐）](../apps/server/internal/relay/plugins/apimart.json) | 18 个图片、22 个视频、3 个音频、14 个对话预设 | [按密钥查询模型](https://docs.apimart.ai/en/api-reference/texts/models/list) |
| [OpenRouter](../apps/server/internal/relay/plugins/openrouter.json) | GPT-4.1、Claude Sonnet、Gemini Flash 对话 | [按账户过滤的目录](https://openrouter.ai/docs/api_reference/models) |
| [硅基流动](../apps/server/internal/relay/plugins/siliconflow.json) | Qwen、DeepSeek 对话，Qwen Image 与 Kolors 文生图 | [模型目录](https://docs.siliconflow.cn/docs/api/models-get)和[生图接口](https://docs.siliconflow.cn/docs/api/images-generations-post) |
| [DMXAPI](../apps/server/internal/relay/plugins/dmxapi.json) | GPT-4.1、Claude Sonnet 对话 | [接入说明](https://doc.dmxapi.cn/jichu.html) |

## APIMart 自动配置

服务端使用同一把密钥依次检查 `GET /v1/balance` 和 `GET /v1/models`。账户目录与预设逐项匹配，只保存匹配成功的绑定。安装结果按类型显示已接入的模型、密钥目录中未找到的预设，以及暂无预设的上游型号数量。可以在渠道的「获取模型」中查看其他型号。

- 图片、视频和音频跟随[项目精选目录](../apps/server/internal/models/curated_catalog.json)，不引入历史任务模板。内置 APIMart 的 `curatedMedia` 由服务端展开，本地插件继续使用下方的显式清单。
- [音乐](https://docs.apimart.ai/en/api-reference/audios/music/generation)和[音效](https://docs.apimart.ai/en/api-reference/audios/music/sounds)共用上游型号。目录出现 `suno` 或 `ai-music` 时分别配置两个功能，两个名称同时出现也只配置一遍。
- 对话采用插件中已配置协议与令牌上限的 14 个预设。仅支持其他协议、缺少必要参数或只有相近名称的型号不会自动上架。57 是预设数，实际接入数取决于密钥权限。

## 上架和费用

- 一个插件创建一个由管理员管理的共享渠道。服务端只查询目录或账户信息，按上游 ID 区分大小写，匹配成功的预设才会启用。部分匹配会列出跳过的型号。零匹配、鉴权失败或写入失败时不保留半套配置。目录可见性无法证明生成额度、地域权限或工具调用能力，具体以账户实际权限为准。
- **模拟计费**下，「验证并上架」保存每次计费操作 1 积分的起始售价，供试算使用。平台不扣用户积分，实际调用仍会消耗中转站余额。所有有对应权限的用户都能使用已上架模型。一项 Agent 任务可能触发多次调用。正式收费前请先复核和调整这些已保存的售价。
- **正式计费**或取消勾选时，只验证并接入。请在「模型管理 → 模型上架与定价」定价上架。插件不会改计费模式、用户余额、采购成本、已上架模型或自动选路。
- 已有同名或同地址渠道时，在原渠道修改密钥或「获取模型」。需要同站点多条线路时，使用「新增渠道」。更新或删除 JSON 不会更改已保存的渠道。已接入的密钥需要在后台单独更换或删除。
- 需要电商工具的默认模型、记忆提取、嵌入模型或第三方存储时，请按各模块的配置要求另行绑定。

## 开发一个插件

1. 从仓库根目录复制[示例文件](../docs/examples/relay-plugin.json)。示例域名为占位符。只接对话时，删掉第二个图片模型即可。

   ```sh
   cp docs/examples/relay-plugin.json relay-plugins/my-relay.json
   ```

   **可选 Logo**　把有权使用的 PNG 和 JSON 放在同一目录，文件名保持一致，例如 `relay-plugins/my-relay.png`。推荐 128 × 128 像素的方形标志，每边最多 512 像素，原文件和服务端重新编码后的图片均不得超过 64 KiB。无需在 JSON 中填图片地址。图片缺失、无效或超限时显示站名首字，插件仍可使用。

   插件选择和接入结果共用同一张 Logo。渠道概览及「全部渠道」按完整 `baseUrl` 匹配插件，改名不影响图标。请在输入密钥前核对域名，Logo 不能证明站点身份。

2. 修改站点和模型字段。文件只描述配置，**不要写 API Key、账号、用户数据或带密钥的地址**。安装社区文件前，请确认目标域名可信，它会收到密钥和后续请求内容。

   | 字段 | 填写方式 |
   | --- | --- |
   | `version`、`id`、`name` | 格式版本为 1。ID 长 2–48 位，以小写字母开头，仅用小写字母、数字和连字符。ID、名称、地址各自唯一。 |
   | `baseUrl`、`provider` | 填写公网 HTTPS 根地址，如 `https://relay.example.com/v1`。不带尾斜杠、查询参数或凭据。通常用 `openai-compatible`。支持 APIMart 协议的站点可选 `apimart`。 |
   | `models` | 1–50 项。上游必须能用 Bearer Key 查询 `GET /models`，返回 `{"data":[{"id":"example-chat"}]}`。OpenRouter 使用 `/models/user`。 |
   | 对话模型 | `templateId` 用 `openai-compatible:chat`。填写 `upstreamModel` 和 `chatConfig`。按官方文档核对令牌字段、上下文、输出上限、图片理解和流式工具调用。`allowScript` 控制能否用于脚本。 |
   | 现有媒体模板 | 兼容相同请求与回执时，填 `{"templateId":"apimart:seedream-4.5"}`。上游 ID 和生成参数由服务端模板解析。 |
   | 自定义媒体 | 用 `custom:image`、`custom:video` 或 `custom:audio` 和 `customMedia`。示例演示同步返回图片 URL。协议只声明相对路径、字段与结果映射。异步任务可参考[协议定义](../apps/server/internal/models/manifest.go)。不同鉴权或自定义二进制协议需开发服务端适配器。 |

3. 有 Go 环境时，在仓库根目录离线校验本地文件。该命令不调用供应商，不写数据库。

   ```sh
   (cd apps/server && OPENGENCANVAS_RELAY_PLUGIN_DIR="$PWD/../../relay-plugins" go test ./internal/relay -run TestRelayLocalPlugins -count=1 -v)
   ```

4. 重启服务并重新打开「中转站插件」。本地 `make api` 默认读取此目录。直接运行 Go 二进制时，可通过 `OPENGENCANVAS_RELAY_PLUGIN_DIR` 指定绝对路径。Compose 默认只读挂载此目录。首次升级需 `docker compose up -d --build server admin`，之后仅修改插件时运行 `docker compose restart server`。确保容器内用户有读取权限。

每个插件是一个最多 128 KiB 的普通 `.json` 文件，不读取子目录、链接或远程脚本。加载顺序为内置优先，同一目录按文件名排序。无效或重复的本地文件会被跳过，原因写入服务端日志。无需安装 Node 包或修改前端。

贡献内置插件时，将审核过的 JSON 放入[内置目录](../apps/server/internal/relay/plugins/)，附上供应商文档、脱敏的请求响应样例和测试范围。内置 Logo 由后台打包，请在 [ProviderIcon](../apps/admin/src/components/icons/provider-icon.tsx) 注册与插件 ID 同名的[本地图片](../apps/admin/public/provider-icons/)，并在[资源清单](../docs/licenses/provider-icons-manifest.json)记录来源和校验值。

## 验证范围

`TestRelayPluginsIntegration` 使用隔离的空 PostgreSQL 和模拟上游，通过管理接口接入、校验权限、强制上架失败并核对回滚，再从普通用户的对话、脚本和媒体目录确认可见性。图片测试使用已保存的硅基流动协议提交模拟请求并解析 URL。Chrome 覆盖 APIMart 默认推荐、完整预设分组、音乐与音效、桌面和窄屏 Logo、切换清空密钥、错误重试、上架结果和刷新后渠道图标。该验证不包含真实付费生成或生产部署。

### 本地复验

在 `apps/server` 目录下，给 `TEST_DATABASE_URL` 指定一个全新的、已安装 pgvector 的隔离 PostgreSQL 空库，库名以 `opengencanvas_auth_test_` 开头。运行下列命令。测试会写入临时用户、渠道和价格，并注入数据库约束验证回滚。

```sh
go test -race -count=1 ./internal/httpapi/__test__ -run '^TestRelayPluginsIntegration$' -v
```

复验浏览器时另用一个空库。为同一条 Go 命令和[浏览器脚本](../tests/integration/relay-plugins-browser.py)设置相同的 `RELAY_UI_DONE`，值为尚不存在的临时文件绝对路径。Go 进程会在本机 18443 启动模拟上游的测试服务。把前后台的 `API_INTERNAL_URL`、`API_PROXY_TARGET` 都设为 `http://127.0.0.1:18443`，并分别设置 `PUBLIC_URL=http://127.0.0.1:3043`、`ADMIN_PUBLIC_URL=http://127.0.0.1:3044`。在对应应用目录以端口 3043、3044 启动 Vite。安装 Python Playwright 和 Chrome 后，从仓库根目录运行 `python3 tests/integration/relay-plugins-browser.py`。脚本完成后通过该文件通知测试服务退出。
