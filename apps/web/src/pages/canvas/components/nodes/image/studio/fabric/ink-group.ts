import {
  LayoutStrategy,
  Group,
  LayoutManager,
  Point,
  util,
  type FabricObject,
  type Path,
  type StrictLayoutContext,
} from 'fabric'
import type { EraserStroke } from '../document/types'

class InkLayout extends LayoutStrategy {
  override calcLayoutResult(context: StrictLayoutContext, objects: FabricObject[]) {
    if (context.type !== 'initialization') return
    // 用中心线定位，粗细不一的子笔迹与擦痕都不会在缩放时推移整层。
    const corners = objects.flatMap((object) => {
      if (object.globalCompositeOperation === 'destination-out') return []
      const center = object.getRelativeCenterPoint()
      const half = new Point(object.width / 2, object.height / 2)
      return [center.subtract(half), center.add(half)]
    })
    const { left, top, width, height } = util.makeBoundingBoxFromPoints(corners)
    return {
      center: new Point(left + width / 2, top + height / 2),
      size: new Point(width, height),
    }
  }
}

export class InkGroup extends Group {
  private preview?: { path: Path; base?: HTMLCanvasElement }

  constructor(strokes: FabricObject[], hasMasks: boolean) {
    super(strokes, {
      // 组本身不着色，固定宽度为选框和缓存留出墨迹边缘，缩小时也不会被裁掉。
      strokeUniform: true,
      strokeWidth: strokes.reduce(
        (max, object) =>
          object.globalCompositeOperation === 'destination-out'
            ? max
            : Math.max(max, object.strokeWidth),
        0,
      ),
      objectCaching: hasMasks,
      noScaleCache: false,
      layoutManager: new LayoutManager(new InkLayout()),
    })
  }

  override _createCacheCanvas() {
    // Chrome 会切换反复合成的缓存的栅格化方式。固定擦除缓存的后端，使预览与导出具有相同的抗锯齿边缘。
    this._cacheCanvas = document.createElement('canvas')
    this._cacheContext = this._cacheCanvas.getContext('2d', {
      willReadFrequently: true,
    })
    this._updateCacheCanvas()
    this.dirty = true
  }

  beginErasing(path: Path) {
    this.set('objectCaching', true)
    this.add(path)
    this.preview = { path }
    this.canvas?.requestRenderAll()
    let dot = true
    return (point: EraserStroke['points'][number]) => {
      if (dot) {
        path.path.pop()
        dot = false
      }
      // 擦痕不参与组边界计算，增长时保持原起点与坐标系。
      path.path.push(['L', point.x, point.y])
      this.set('dirty', true)
      this.canvas?.requestRenderAll()
    }
  }

  override drawObject(...args: Parameters<Group['drawObject']>) {
    const preview = this.preview
    if (!preview) return super.drawObject(...args)
    const [ctx] = args
    if (!preview.base) {
      // 当前手势之前的墨迹只栅格化一次，随后每帧仅合成这一笔擦痕。
      preview.path.visible = false
      super.drawObject(...args)
      preview.path.visible = true
      const base = document.createElement('canvas')
      base.width = ctx.canvas.width
      base.height = ctx.canvas.height
      base.getContext('2d')!.drawImage(ctx.canvas, 0, 0)
      preview.base = base
    } else {
      ctx.save()
      ctx.resetTransform()
      ctx.drawImage(preview.base, 0, 0)
      ctx.restore()
    }
    preview.path.render(ctx)
  }
}
