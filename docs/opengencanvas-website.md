# OpenGenCanvas 官网与 SEO

## 当前首页（2026-12-21）

官网使用共享 OpenGenCanvas 标识。首页及其搜索、弹层和页脚只提供站内入口。公告与 Google 登录继续使用既有配置。页面文案及导航数据见 [官网文案](../apps/web/src/i18n/messages/marketing.ts)。

- 保留首页结构、六组产品页签、模型展示、工作流、工具分类、案例、视频轮播、团队、积分和常见问题。模型卡片打开相应工具，实际可用型号以登录后的工作区为准。
- 个人和团队积分分别引导至 `/credits` 与 `/teams`。撤下外部订阅价格、客户背书及未经证实的权益。当前没有公开的本站法务和客服地址，页脚不展示这些入口。
- 官网静态目录为 `apps/web/public/marketing/opengencanvas/`。分享图和首页共用 `hero-v1.webp`（1774 × 887）。页面使用[项目生成的图片](opengencanvas-website-assets.json)、工具封面、产品截图和系统字体。原先从外站获取的 43 份素材和字体已移出发布目录。
- 演示片 `showreel.mp4` 使用项目已有的 fashion、product、collage、architecture 和 scene 五段本地视频顺序拼接，共 25 秒，无音轨。产品和视频预览复用[视频示例配置](../packages/client/src/lib/video-examples.ts)。
- 通过[品牌回归测试](../apps/web/src/pages/marketing/__tests__/brand.test.tsx)检查两种登录状态下的静态页面、路由、锚点、工具参数与素材。浏览器和构建结果见品牌验收。

下方 11 月记录保留当时的取样和决策，当前首页以本节为准。

## SEO 合同

官网首页固定在 `/`。访客和已登录用户都看到官网，已登录用户通过「Open workspace」进入 `/workbench`。旧官网地址 `/home` 以 HTTP 301 跳转到根路径，保留查询参数和页内锚点。旧工作台书签 `/?scopeId=…` 跳转到相应空间的 `/workbench?scopeId=…`。

权威来源为既有 `PUBLIC_URL`。Start 服务器只公开解析后的官网 origin，前端不会读取整份环境变量，也不使用请求 Host 构造 canonical。Compose 的 web 服务同步传入同一个 `PUBLIC_URL`，无需另设一套 SEO 域名配置。

| 设置 | 默认与行为 |
| --- | --- |
| 名称／描述 | `lib/marketing/seo.ts` 中的 OpenGenCanvas 实际功能描述，SSR 输出 |
| Canonical | 正式公开 HTTPS origin 的 `/`，与 sitemap、分享网址和结构化数据中的首页一致 |
| 分享卡片 | Open Graph、Twitter large image、中文 locale、OpenGenCanvas 首屏图的绝对地址和实际尺寸 |
| 结构化数据 | `WebSite` 与 `WebApplication`，不包含虚构评分、用户数、套餐价格或文章 |
| `robots.txt` | 正式域名允许公开官网，排除账户、后台、画布、工具与服务端接口等路径 |
| `sitemap.xml` | 只有已发布且有内容的 canonical 首页；没有空内容或私有路径 |
| 无域名／开发环境 | 无效、非 HTTPS、本地地址、IP、含凭据／查询／非根路径的配置不启用收录；robots 全站禁止、sitemap 为空、页面 noindex |
| 工作台 | `/workbench` 需要登录，页面使用 `noindex`，robots.txt 排除该路径 |
| 保存／生效 | 沿用部署环境变量；重启 Web 进程后读取。没有数据库配置写入 |

要在实际部署启用收录，需要将 `PUBLIC_URL` 设置为项目真实公网 HTTPS origin，并确保 Web 运行环境收到该值。当前 localhost 预览保持 noindex。未配置 Search Console 验证、提交 sitemap 或对外发布；没有提供正式域名时不会杜撰 canonical。

实现依据：[TanStack Start SEO 文档](https://tanstack.com/start/latest/docs/framework/react/guide/seo)、[Google canonical 文档](https://developers.google.com/search/docs/crawling-indexing/consolidate-duplicate-urls)。没有宣称这些基础设置保证排名或富媒体结果展示。

## Google 自动登录能力（2026-11-12 更新）

Google 登录和绑定需要配置自己的 Client ID。已有本地 Session 时沿用应用登录；匿名首页和登录页可请求 One Tap。自动选择取决于 Google 既有授权与浏览器策略，不能保证每次无点击进入。

邀请制保持，用户先登录已有账号后在 `/account` 绑定；不会按邮箱自动合并或创建账户。Go 验证真实 Google 签名、audience、issuer、过期与 nonce，成功后签发既有本地 Session。

配置、持久化和接口见 [Google 登录](google-sign-in.md)，模拟公钥、真实数据库与浏览器验证边界见 [验收记录](verification/google-sign-in.md)。下方验证是官网恢复时的历史记录，Google 状态以上述最新记录为准。

## 根路由验收（2026-11-20）

- 本地浏览器验证了匿名和已登录首页、登录后进入 `/workbench`、从官网打开工作台，以及带空间参数的旧书签。访问 `/home?utm_source=seo#pricing` 后，查询参数和锚点均保留在根路径。
- 使用临时 HTTPS `PUBLIC_URL` 检查生产构建的服务端响应。两种登录状态下的 `/` 都只输出一个指向根路径的 canonical，sitemap 只列出这个地址。已登录工作台返回 `noindex`，访客进入工作台会跳转登录。

## 官网恢复时的验证（2026-11-12）

- 改动源码 Oxfmt／Oxlint 通过，Web 类型检查和生产构建通过。构建保留已有依赖警告。
- 新增 SEO 测试 14 项通过，覆盖配置解析、本地不收录、公开 canonical、私有工作台与诚实 schema。
- 生产构建启动临时本地进程，以测试专用 HTTPS origin 检查 `/`、`/home`、robots、sitemap、登录及受保护路由。SSR metadata／JSON-LD、单一 canonical、只含首页的 sitemap 通过；伪造请求 Host 不改变输出。这个 origin 只用于本地测试，不代表已经配置或部署该域名。
- Compose 使用不含真实凭据的临时校验值完成 `docker compose config --quiet`；未启动或修改容器。直接读取当前环境时缺少既有必填 `REALTIME_PROXY_KEY`，没有补写或覆盖 `.env`。
- Chrome 桌面 1512×827、手机 390×844 实测无文档横向溢出；当前已加载图片无破损、控制台 error 为空。产品页签、键盘选择、手机菜单、搜索、分类和 FAQ 已操作验证。
- 浏览器确认已登录 `/` 为原工作台且 noindex；官网没有旧品牌、原站外链、Google 登录脚本或未落地的注册入口。临时视口已重置，官网预览保留。
- 本轮截图由 CUA 在聊天中显示，工具未提供本地截图路径；没有将生成图片作为网站渲染截图。未进行实体触屏、读屏、缩放或浏览器减少动画偏好的专门实测。
- 未创建业务记录、发起生成、提交配置或运行 Go／数据库回归。

一次测试命令 `pnpm --filter @opengencanvas/web test -- src/pages/marketing/__tests__/seo.test.ts` 被 Vitest 当作全套运行，结果为 **801 通过／3 失败**。随后改用 `pnpm --filter @opengencanvas/web exec vitest run src/pages/marketing/__tests__/seo.test.ts` 精确运行，14 项通过。未再次运行全套测试。三个无关失败是：

- `connections-page.test.tsx` 两项：现有 Router mock 缺少 `useBlocker`。
- `runtime-presentation.test.ts` 一项：现有停止／未知结果提示与旧文案断言不一致。

未修改这些页面、hook 或断言。原始日志、正式构建 HTTP 检查与本轮浏览器记录保存于忽略的 `output/opengencanvas-website/`。
