# -*- coding: utf-8 -*-
"""Export one frame of a Maya model panel to a new local PNG. See README.md."""
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

from maya import cmds


def _visible_panels():
    visible = set(cmds.getPanel(visiblePanels=True) or [])
    return [p for p in (cmds.getPanel(type="modelPanel") or []) if p in visible]


def _publish_png(source, target):
    # Reserve the destination exclusively even if a file appeared during rendering.
    with source.open("rb") as image:
        if image.read(8) != b"\x89PNG\r\n\x1a\n":
            raise ValueError("视口导出结果不是有效的 PNG")
        image.seek(0)
        destination = target.open("xb")
        try:
            with destination:
                shutil.copyfileobj(image, destination)
        except OSError:
            target.unlink(missing_ok=True)
            raise


def export_png(panel, filepath):
    if panel not in _visible_panels():
        raise ValueError("所选视口已关闭或隐藏，请重新打开导出窗口")
    target = Path(filepath).expanduser()
    if not target.name:
        raise ValueError("请输入 PNG 文件名")
    if target.suffix.lower() != ".png":
        target = target.with_name(target.name + ".png")
    if not target.parent.is_dir():
        raise ValueError("请选择已存在的目录")
    if target.exists() or target.is_symlink():
        raise FileExistsError("文件已存在，请使用新文件名")
    with TemporaryDirectory(prefix="opengencanvas-", dir=str(target.parent)) as folder:
        temp_png = Path(folder) / "frame.png"
        cmds.playblast(
            editorPanelName=panel,
            frame=[cmds.currentTime(query=True)],
            format="image",
            compression="png",
            completeFilename=temp_png.as_posix(),
            percent=100,
            quality=100,
            showOrnaments=False,
            viewer=False,
            offScreen=True,
        )
        if not temp_png.is_file():
            raise RuntimeError("导出已取消或视口未生成 PNG")
        _publish_png(temp_png, target)
    return target


def show():
    """Choose a visible camera view, then save a single still."""
    panels = _visible_panels()
    if not panels:
        cmds.warning("请先打开一个模型视口")
        return
    focus = cmds.getPanel(withFocus=True)
    name = "OpenGenCanvasExportPNGWindow"
    if cmds.window(name, exists=True):
        cmds.deleteUI(name, window=True)
    window = cmds.window(name, title="OpenGenCanvas 视口导出", sizeable=False)
    cmds.columnLayout(adjustableColumn=True, rowSpacing=10, width=330)
    selector = cmds.optionMenu(label="视口")
    for panel in panels:
        camera = cmds.modelPanel(panel, query=True, camera=True)
        cmds.menuItem(label="{}  ·  {}".format(camera, panel))
    if focus in panels:
        cmds.optionMenu(selector, edit=True, select=panels.index(focus) + 1)

    def choose_file(*_):
        panel = panels[cmds.optionMenu(selector, query=True, select=True) - 1]
        files = cmds.fileDialog2(fileMode=0, fileFilter="PNG (*.png)", caption="导出当前帧")
        if not files:
            return
        try:
            output = export_png(panel, files[0])
        except (OSError, RuntimeError, ValueError, TypeError) as exc:
            cmds.warning("导出失败，请检查视口和保存路径。{}".format(exc))
            return
        cmds.confirmDialog(title="OpenGenCanvas", message="已导出 " + str(output), button=["确定"])

    cmds.button(label="导出当前帧为 PNG…", command=choose_file, height=34)
    cmds.showWindow(window)


if __name__ == "__main__":
    show()
