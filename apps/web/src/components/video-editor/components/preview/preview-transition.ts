import { createTransitionPainter, drawEditTransition } from '../../rendering/edit-transitions'
import type { createClipFramePainter } from '../../rendering/draw-clip-frame'
import type { MediaClip } from '../../types'

// 主画布可能已经绘制过无 CORS 的素材。只上传当前两张独立图层，保留各自调色、透明度与构图。
export function createPreviewTransition(paint: ReturnType<typeof createClipFramePainter>) {
  const painter = createTransitionPainter()
  const first = document.createElement('canvas').getContext('2d')!
  const second = document.createElement('canvas').getContext('2d')!
  let previousReadable = true
  return {
    draw(
      output: CanvasRenderingContext2D,
      left: MediaClip,
      before: HTMLVideoElement | HTMLImageElement,
      right: MediaClip,
      after: HTMLVideoElement | HTMLImageElement,
      progress: number,
      readable: boolean,
    ) {
      const { width, height } = output.canvas
      for (const layer of [first, second]) {
        // 从不允许读取的素材切回来时，重置画布以恢复可读性。
        if (layer.canvas.width !== width || (readable && !previousReadable))
          layer.canvas.width = width
        if (layer.canvas.height !== height) layer.canvas.height = height
        layer.clearRect(0, 0, width, height)
      }
      previousReadable = readable
      paint(first, before, left, width, height)
      paint(second, after, right, width, height)
      const kind = right.transition!.kind
      if (readable) painter.draw(first, second.canvas, kind, progress)
      else drawEditTransition(first, second.canvas, kind, progress)
      output.drawImage(first.canvas, 0, 0)
    },
    dispose: painter.dispose,
  }
}
