# Open AI Canvas 技能来源

- 来源：本地参考仓库 `../github/open-ai-canvas/open-ai-canvas/backend/builtin`
- 上游项目：[Open AI Canvas](https://github.com/Hello-job/open-ai-canvas)
- 上游修订：`39b8116dc1a43c476698d084952f88b741782f4b`
- 导入日期：2026-10-28
- 许可证：MIT，全文见 `docs/licenses/open-ai-canvas.txt`
- 导入范围：72 个文本技能包，共 813 个 Markdown 文件
- 本地标识：保留上游 `skillId`，并统一添加 `oac-` 前缀，避免与 OpenGenCanvas 原生技能冲突
- 本地目录：使用中文技能名（如 `短剧实战手册/`）；`skills/catalog.json` 通过 `directory` 将目录与稳定的 `id` 对应，数字 ID 不再作为文件夹名

## 本地适配

OpenGenCanvas 保留上游技能正文和卡片资料，不直接执行上游平台专用工具名。运行时把技能正文、补充资料和修订哈希一起冻结到加密任务快照中；模型只能通过 `read_skill_file` 读取当前任务已冻结包内的精确相对路径。

`apps/server/internal/agent/skills/compatibility.md` 定义了 OpenGenCanvas 的兼容边界：画布读写、媒体生成和模型选择必须使用 OpenGenCanvas 现有工具、当前用户选中的模型和既有权限。技能文件只提供创作方法，不授予新权限，也不能引入脚本执行能力。

## 未导入内容

上游 `影视剧作工坊` 暂未导入。该包包含 Python、FFmpeg 工作流和大体积脚本资源，超过当前只读文本技能包的安全合同。待 OpenGenCanvas 具备受控脚本沙箱、资源限额和对应产物持久化合同后再单独评估。
