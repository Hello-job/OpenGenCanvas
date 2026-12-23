import { Path, type FabricObject, type TSimplePathData } from 'fabric'
import type { EraserStroke, PathElement, PenDraft, PenElement } from '../document/types'
import { InkGroup } from './ink-group'

const roundStroke = {
  fill: null,
  strokeLineCap: 'round',
  strokeLineJoin: 'round',
  strokeUniform: true,
  objectCaching: false,
} as const

export function createPenPath(
  draft: Pick<PenDraft, 'anchors' | 'closed' | 'stroke' | 'strokeWidth'>,
) {
  const [first, ...rest] = draft.anchors
  const commands: TSimplePathData = []
  if (first) {
    commands.push(['M', first.x, first.y])
    let previous = first
    if (draft.closed && rest.length >= 2) rest.push(first)
    for (const anchor of rest) {
      const a = previous.out ?? previous
      const b = anchor.in ?? anchor
      commands.push(['C', a.x, a.y, b.x, b.y, anchor.x, anchor.y])
      previous = anchor
    }
  }
  return new Path(commands, {
    ...roundStroke,
    stroke: draft.stroke,
    strokeWidth: draft.strokeWidth,
  })
}

class EraserPath extends Path {
  override _render(ctx: CanvasRenderingContext2D) {
    const [start, end] = this.path
    if (this.path.length !== 2 || start[1] !== end[1] || start[2] !== end[2]) {
      super._render(ctx)
      return
    }
    // 浏览器可能跳过零长度线段。点擦显式绘圆，并保持与连续擦痕一样的固定宽度。
    const scale = this.getObjectScaling()
    const radius = this.strokeWidth / 2
    ctx.beginPath()
    ctx.ellipse(0, 0, radius / scale.x, radius / scale.y, 0, 0, Math.PI * 2)
    ctx.fillStyle = 'black'
    ctx.fill()
  }
}

export function createEraserPath(mask: EraserStroke) {
  const [first, ...rest] = mask.points
  if (!first) return
  const commands: TSimplePathData = [['M', first.x, first.y]]
  // Fabric 通过线段端点确定路径中心。
  if (!rest.length) commands.push(['L', first.x, first.y])
  for (const pt of rest) commands.push(['L', pt.x, pt.y])
  return new EraserPath(commands, {
    ...roundStroke,
    stroke: 'black',
    strokeWidth: mask.width,
    globalCompositeOperation: 'destination-out',
  })
}

export function createInkObject(el: PathElement | PenElement): FabricObject {
  const strokes: FabricObject[] = []
  const masks = el.eraserStrokes ?? []
  let applied = 0
  const applyErasers = (count: number) => {
    for (const mask of masks.slice(applied, count)) {
      const eraser = createEraserPath(mask)
      if (eraser) strokes.push(eraser)
    }
    applied = count
  }
  if (el.type === 'pen' && el.anchors?.length) {
    strokes.push(createPenPath({ ...el, anchors: el.anchors, closed: Boolean(el.closed) }))
  } else {
    let commands: TSimplePathData = []
    let stroke = el.stroke
    let strokeWidth = el.strokeWidth
    const finish = () => {
      if (commands.length) strokes.push(new Path(commands, { ...roundStroke, stroke, strokeWidth }))
    }
    for (const pt of el.points) {
      if (!commands.length || pt.move || pt.stroke || pt.strokeWidth) {
        finish()
        if (pt.precedingErasers) applyErasers(pt.precedingErasers)
        commands = [['M', pt.x, pt.y]]
        stroke = pt.stroke ?? stroke
        strokeWidth = pt.strokeWidth ?? strokeWidth
      } else {
        commands.push(['L', pt.x, pt.y])
      }
    }
    finish()
  }
  applyErasers(masks.length)
  // 将擦除限制在本图层的缓存中，透明区域透出下方图层。
  return new InkGroup(strokes, masks.length > 0)
}

// PencilBrush 的轨迹包含二次曲线。按曲率采样，写回旧文档支持的折线格式。
export function pencilStrokePoints(path: Path): PathElement['points'] {
  const points: PathElement['points'] = []
  for (const command of path.path) {
    if (command[0] === 'M' || command[0] === 'L') {
      points.push({ x: command[1], y: command[2] })
    } else if (command[0] === 'Q') {
      const start = points[points.length - 1]
      const [, cx, cy, x, y] = command
      const bend = Math.hypot(start.x - 2 * cx + x, start.y - 2 * cy + y)
      const steps = Math.max(1, Math.ceil(Math.sqrt(bend)))
      for (let i = 1; i <= steps; i++) {
        const t = i / steps
        const u = 1 - t
        points.push({
          x: u * u * start.x + 2 * u * t * cx + t * t * x,
          y: u * u * start.y + 2 * u * t * cy + t * t * y,
        })
      }
    }
  }
  return points
}
