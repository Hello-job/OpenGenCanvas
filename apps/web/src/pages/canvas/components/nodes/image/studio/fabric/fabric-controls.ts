import { Control, controlsUtils, type Canvas, type FabricObject } from 'fabric'

// 文档支持独立缩放和旋转。边缘手柄配合 Shift 时，从对边的中点等比缩放。
export function configureLayerControls(object: FabricObject, canvas: Canvas, regularStar: boolean) {
  for (const key of ['ml', 'mr', 'mt', 'mb']) {
    const horizontal = key === 'ml' || key === 'mr'
    const scale = horizontal ? controlsUtils.scalingX : controlsUtils.scalingY
    const control = object.controls[key]
    control.cursorStyleHandler = controlsUtils.scaleCursorStyleHandler
    control.actionHandler = (event, transform, x, y) => {
      const changed = scale(event, transform, x, y)
      if (changed && (regularStar || event.shiftKey)) {
        const { target, original } = transform
        if (horizontal) target.set('scaleY', (original.scaleY * target.scaleX) / original.scaleX)
        else target.set('scaleX', (original.scaleX * target.scaleY) / original.scaleY)
      }
      return changed
    }
  }
  const rotate = object.controls.mtr
  rotate.render = controlsUtils.renderCircleControl
  // 满版底图的旋转手柄会落在画板外，改放在同一条边的内侧。
  rotate.positionHandler = function (dim, matrix, target, control) {
    this.offsetY = -40
    const outside = Control.prototype.positionHandler.call(this, dim, matrix, target, control)
    const margin = target.cornerSize / 2
    if (
      outside.x >= margin &&
      outside.x <= canvas.width - margin &&
      outside.y >= margin &&
      outside.y <= canvas.height - margin
    )
      return outside
    this.offsetY = 40
    return Control.prototype.positionHandler.call(this, dim, matrix, target, control)
  }
}
