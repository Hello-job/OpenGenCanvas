# OpenGenCanvas 本地 3D 渲染导出

按使用的软件选择一个脚本，导出一帧 PNG，再回到 OpenGenCanvas 的图片工具手动上传。脚本在本机运行，不联网，也不会提交 AI 任务。请使用新的文件名，避免覆盖已有画面。

## Blender 相机渲染

1. 下载 [opengencanvas_blender.py](./opengencanvas_blender.py)。打开 Blender 的「编辑 → 偏好设置 → 插件」，在菜单中选「从磁盘安装」，选择下载的文件并启用「OpenGenCanvas 相机渲染」。旧版可使用「安装」。
2. 给场景指定活动相机，选定时间轴上的帧，检查渲染引擎、输出尺寸和透明背景设置。
3. 选择「文件 → 导出 → OpenGenCanvas 相机渲染 (.png)」，指定新文件名，等待渲染结束。若只想运行一次，可在 Blender 文本编辑器打开脚本并点「运行脚本」。

插件调用 [Blender 的单帧渲染](https://docs.blender.org/api/main/bpy.ops.render.html)，将渲染结果保存为 8 位 PNG，启用透明背景时保留透明通道。场景原输出路径不变，图片格式设置在保存后恢复。已有合成器、序列编辑器和渲染回调仍可能影响渲染内容或产生额外输出。

## Maya 视口导出

1. 下载 [opengencanvas_maya.py](./opengencanvas_maya.py)，使用 Python 3 的 Maya。将视口切换到想导出的相机，调整显示模式、窗口尺寸和时间轴帧。
2. 在「窗口 → 常规编辑器 → 脚本编辑器」中打开 Python 标签，载入脚本并执行全部内容。也可将文件放入 Maya 的用户 scripts 目录，重启 Maya 后在 Python 标签执行以下两行。

   ```python
   import opengencanvas_maya
   opengencanvas_maya.show()
   ```

3. 在「OpenGenCanvas 视口导出」窗口按相机名选择可见视口，点击「导出当前帧为 PNG」，选择新文件名。若视口布局变更，请重新打开导出窗口。

脚本通过 [Maya Playblast](https://help.autodesk.com/cloudhelp/2025/ENU/Maya-Tech-Docs/CommandsPython/playblast.html) 捕获选中视口的一帧，关闭视口装饰。画面来自视口预览，精度由视口尺寸和显示模式决定。需要 Arnold 最终效果时，请在 Maya 中完成正式渲染并另存为 PNG。

## 导入 OpenGenCanvas

打开需要图片输入的工具，点击上传并选择刚导出的 PNG。检查预览、参数和积分报价后再提交生成。只在本机导出 PNG 不会扣除 OpenGenCanvas 积分。
