export type FrameTool = 'rectangle' | 'brush' | 'arrow' | 'text' | 'eraser' | 'pin'
export type FramePoint = { x: number; y: number }
export type FrameMark = {
  tool: FrameTool
  color: string
  points: FramePoint[]
  text: string
}

export function drawFrameMark(context: CanvasRenderingContext2D, mark: FrameMark) {
  const start = mark.points[0]
  const end = mark.points[mark.points.length - 1]
  const unit = Math.max(1, Math.min(context.canvas.width, context.canvas.height) / 180)
  context.save()
  context.strokeStyle = context.fillStyle = mark.color
  context.lineWidth = unit * 1.8
  context.lineCap = context.lineJoin = 'round'
  context.beginPath()
  switch (mark.tool) {
    case 'rectangle':
      context.strokeRect(start.x, start.y, end.x - start.x, end.y - start.y)
      break
    case 'pin':
      context.arc(start.x, start.y, unit * 4, 0, Math.PI * 2)
      context.fill()
      context.strokeStyle = 'white'
      context.lineWidth = unit
      context.stroke()
      break
    case 'text':
      context.font = `600 ${unit * 10}px sans-serif`
      context.textBaseline = 'top'
      context.fillText(mark.text, start.x, start.y)
      break
    case 'arrow': {
      const angle = Math.atan2(end.y - start.y, end.x - start.x)
      const head = Math.min(unit * 9, Math.hypot(end.x - start.x, end.y - start.y) / 2)
      context.moveTo(start.x, start.y)
      context.lineTo(end.x, end.y)
      for (const direction of [-0.55, 0.55]) {
        context.moveTo(end.x, end.y)
        context.lineTo(
          end.x - head * Math.cos(angle + direction),
          end.y - head * Math.sin(angle + direction),
        )
      }
      context.stroke()
      break
    }
    default:
      if (mark.tool === 'eraser') {
        // The overlay is separate from the video. Erasing strokes preserves the source pixels.
        context.globalCompositeOperation = 'destination-out'
        context.lineWidth = unit * 10
      }
      context.moveTo(start.x, start.y)
      for (const p of mark.points.slice(1)) context.lineTo(p.x, p.y)
      context.stroke()
      context.beginPath()
      context.arc(end.x, end.y, context.lineWidth / 2, 0, Math.PI * 2)
      context.fill()
  }
  context.restore()
}

export async function annotatedVideoFrame(video: HTMLVideoElement, overlay: HTMLCanvasElement) {
  if (video.readyState < 2 || video.seeking) throw new Error('请等待视频帧加载完成')
  const output = document.createElement('canvas')
  output.width = video.videoWidth
  output.height = video.videoHeight
  const ctx = output.getContext('2d')
  if (!ctx) throw new Error('浏览器不支持视频帧标注')
  ctx.drawImage(video, 0, 0)
  ctx.drawImage(overlay, 0, 0, output.width, output.height)
  const blob = await new Promise<Blob>((resolve, reject) =>
    output.toBlob(
      (value) => (value ? resolve(value) : reject(new Error('视频帧导出失败'))),
      'image/png',
    ),
  )
  return new File([blob], '视频帧标注.png', { type: 'image/png' })
}
