"""Render the current scene camera to a new local PNG. See README.md."""
import shutil
from pathlib import Path
from tempfile import TemporaryDirectory

import bpy
from bpy_extras.io_utils import ExportHelper


bl_info = {
    "name": "OpenGenCanvas 相机渲染",
    "author": "OpenGenCanvas",
    "version": (1, 0, 0),
    "blender": (3, 6, 0),
    "location": "File > Export > OpenGenCanvas",
    "description": "将当前场景的相机画面导出为本地 PNG",
    "category": "Import-Export",
}


def _save_png(scene, result, output):
    settings = scene.render.image_settings
    previous = settings.file_format, settings.color_mode, settings.color_depth
    try:
        settings.file_format = "PNG"
        settings.color_mode = "RGBA" if scene.render.film_transparent else "RGB"
        settings.color_depth = "8"
        result.save_render(str(output), scene=scene)
    finally:
        settings.file_format = previous[0]
        if settings.color_mode != previous[1]:
            settings.color_mode = previous[1]
        if settings.color_depth != previous[2]:
            settings.color_depth = previous[2]


def _publish_png(source, target):
    # Reserve the destination exclusively even if a file appeared during rendering.
    with source.open("rb") as image:
        if image.read(8) != b"\x89PNG\r\n\x1a\n":
            raise ValueError("渲染结果不是有效的 PNG")
        image.seek(0)
        destination = target.open("xb")
        try:
            with destination:
                shutil.copyfileobj(image, destination)
        except OSError:
            target.unlink(missing_ok=True)
            raise


def render_png(scene, filepath):
    if scene.camera is None:
        raise ValueError("请先为当前场景指定活动相机")
    target = Path(bpy.path.abspath(filepath)).expanduser()
    if target.suffix.lower() != ".png" or not target.parent.is_dir():
        raise ValueError("请选择已存在的目录并输入 PNG 文件名")
    if target.exists() or target.is_symlink():
        raise FileExistsError("文件已存在，请使用新文件名")
    with TemporaryDirectory(prefix="opengencanvas-", dir=str(target.parent)) as folder:
        status = bpy.ops.render.render(scene=scene.name, write_still=False)
        result = bpy.data.images.get("Render Result")
        if "FINISHED" not in status or result is None:
            raise RuntimeError("渲染已取消或未得到画面")
        temp_png = Path(folder) / "frame.png"
        _save_png(scene, result, temp_png)
        _publish_png(temp_png, target)
    return target


class OPENGENCANVAS_OT_export_png(bpy.types.Operator, ExportHelper):
    bl_idname = "export_scene.opengencanvas_png"
    bl_label = "OpenGenCanvas 相机渲染 (.png)"
    bl_description = "渲染当前帧，另存为新的 PNG 文件"
    filename_ext = ".png"
    filter_glob: bpy.props.StringProperty(default="*.png", options={"HIDDEN"})
    check_existing: bpy.props.BoolProperty(default=False, options={"HIDDEN"})

    def execute(self, context):
        try:
            output = render_png(context.scene, self.filepath)
        except (OSError, RuntimeError, ValueError, TypeError) as exc:
            self.report({"ERROR"}, str(exc))
            return {"CANCELLED"}
        self.report({"INFO"}, "已导出 " + str(output))
        return {"FINISHED"}


def _menu(self, context):
    self.layout.operator(OPENGENCANVAS_OT_export_png.bl_idname)


def register():
    bpy.utils.register_class(OPENGENCANVAS_OT_export_png)
    bpy.types.TOPBAR_MT_file_export.append(_menu)


def unregister():
    bpy.types.TOPBAR_MT_file_export.remove(_menu)
    bpy.utils.unregister_class(OPENGENCANVAS_OT_export_png)


if __name__ == "__main__":
    if not hasattr(bpy.types, "EXPORT_SCENE_OT_opengencanvas_png"):
        register()
    if not bpy.app.background:
        bpy.ops.export_scene.opengencanvas_png("INVOKE_DEFAULT")
