# Windows 自动部署

适用于 Windows 安装包创建的 `ogc-windows`。更新工具只需放在安装包目录，独立于用于构建的 Git 工作区。首次安装和启用公网仍分别由 `1-Install.cmd` 和 `2-Publish.cmd` 完成。

## 一次性设置

1. 已安装的服务器把 `update.mjs` 和编号 5、6、7 的三个命令文件放到 `1-Install.cmd` 旁边。不要放入下级 `OpenGenCanvas` 源码目录。保留原来的 `.admin-created`、`OpenGenCanvas\.env`、数据库和媒体卷。
2. 使用平时运行 Docker Desktop 的 Windows 用户登录。确保此用户能读取 GitHub 仓库。若为私有仓库，在源码目录运行 `git ls-remote origin refs/heads/main` 并用 Git Credential Manager 完成登录。不要把访问令牌写到脚本或仓库地址中。
3. 先备份数据库、媒体和密钥。双击 `5-Enable-Auto-Deploy.cmd`，创建当前用户的 Windows 计划任务。之后保持该用户登录、Docker Desktop 运行。锁屏可以继续运行，注销或睡眠会中断。重启后登录即可，任务会检查离线期间的更新。
4. 在开发电脑上把要上线的代码推送或合并到 `Hello-job/OpenGenCanvas` 的 `main`。如果当前分支就是 main，提交完成后执行 `git push origin main`。本地提交以及其他分支上的提交不会上线。
5. 首次验证可以双击 `6-Update-Now.cmd`，或等下一次定时检查。核对安装目录的 `auto-deploy.log` 中的提交号，用手机在外网登录并打开已有画布。没有版本变化时不会重启服务。

| 操作           | 双击                        | 在安装目录执行的等效命令  |
| -------------- | --------------------------- | ------------------------- |
| 每两分钟检查   | `5-Enable-Auto-Deploy.cmd`  | `node update.mjs enable`  |
| 立即检查或重试 | `6-Update-Now.cmd`          | `node update.mjs now`     |
| 取消后续检查   | `7-Disable-Auto-Deploy.cmd` | `node update.mjs disable` |

停用计划任务会保留网站及正在执行的部署。临时关闭公网用 `3-Private.cmd`。移动安装目录、关停服务维护或升级部署工具前，先停用计划任务并等本次部署结束。

## 运行方式和失败处理

服务器只主动访问 GitHub，无需新增公网端口、Webhook 或 GitHub 写权限。更新依据远端 main 的最新提交，不等待 GitHub Actions。能合并到 main 的人可以更改服务器上运行的代码。请限制 main 写入权限，需要审核和测试时在 GitHub 上为该分支设置合并前检查。

- 仅快进更新。检测到服务器源码改动、强推造成的分叉、目标提交包含根目录 .env、异常端口或卷映射时停止，保留现场。不要在服务器源码目录内存放脚本、日志或手改业务代码。
- 在临时 Git 工作树中验证 Compose 并构建镜像，需要额外的磁盘空间。构建失败时保留正在运行的容器，同一提交等 30 分钟再自动尝试。新提交和立即更新可以提前触发。
- 切换时沿用原项目名、.env 和卷。Compose 会执行项目迁移并重建有变化的服务，可能短暂断开连接。含不兼容迁移的版本应提前停用自动部署并按项目升级说明操作。
- 切换后检查前后台、API、实时服务运行状态和队列 smoke。失败时保留 .deploy-pending，暂停后续自动部署。到源码目录查看 `docker compose ps -a` 和 `docker compose logs --tail=100 migrate server gateway`。核实数据库状态并修复后运行 6，成功后恢复。程序不会自动回滚数据库。
- 异常断电后如出现 .deploy-lock，请用任务管理器核对文件内的进程号。仅在确认没有任何部署或构建进程后清除该锁，再运行 6。不要删除 .env 或数据卷。
- 更新器本身随安装包单独分发。部署代码不会更改 Tailscale 公网设置。

[Windows 计划任务参数](https://learn.microsoft.com/windows-server/administration/windows-commands/schtasks-create) · [Docker Compose 启动与等待](https://docs.docker.com/reference/cli/docker/compose/up/) · [项目升级说明](../../docs/admin-deployment.md)
