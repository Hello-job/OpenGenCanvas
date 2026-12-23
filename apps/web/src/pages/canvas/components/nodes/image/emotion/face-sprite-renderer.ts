import { portraitSpriteRect } from './portrait-sprites'

export function createFaceSpriteRenderer(
  gaze: HTMLImageElement,
  mouth: HTMLImageElement | null,
  surface: HTMLCanvasElement,
) {
  const context = surface.getContext('2d')
  if (!context) return null
  const size = surface.width
  const eyes = document.createElement('canvas')
  const mask = document.createElement('canvas')
  eyes.width = eyes.height = mask.width = mask.height = size
  const eyeContext = eyes.getContext('2d')
  const maskContext = mask.getContext('2d')
  if (!eyeContext || !maskContext) return null
  // 两套胸像已对齐眼线；羽化区域只覆盖双眼，避免覆盖嘴型或叠加整张头部。
  maskContext.translate(size * 0.5, size * 0.365)
  maskContext.scale(size * 0.2, size * 0.085)
  const gradient = maskContext.createRadialGradient(0, 0, 0.65, 0, 0, 1)
  gradient.addColorStop(0, '#fff')
  gradient.addColorStop(1, 'transparent')
  maskContext.fillStyle = gradient
  maskContext.fillRect(-1, -1, 2, 2)

  return (gazeIndex: number, mouthIndex: number | null) => {
    context.clearRect(0, 0, size, size)
    if (mouthIndex === null || !mouth) {
      context.drawImage(gaze, ...portraitSpriteRect('gaze', gazeIndex), 0, 0, size, size)
      return
    }
    context.drawImage(mouth, ...portraitSpriteRect('mouth', mouthIndex), 0, 0, size, size)
    eyeContext.clearRect(0, 0, size, size)
    eyeContext.drawImage(gaze, ...portraitSpriteRect('gaze', gazeIndex), 0, 0, size, size)
    eyeContext.globalCompositeOperation = 'destination-in'
    eyeContext.drawImage(mask, 0, 0)
    eyeContext.globalCompositeOperation = 'source-over'
    context.drawImage(eyes, 0, 0)
  }
}
