import { portraitSpriteRect } from './portrait-sprites'

export function createEmotionSpriteRenderer(image: HTMLImageElement, surface: HTMLCanvasElement) {
  const context = surface.getContext('2d')
  if (!context) return null
  return (index: number) => {
    context.clearRect(0, 0, surface.width, surface.height)
    // 整张表情图一次绘制，不再拼接中性头部或使用面部遮罩。
    context.drawImage(
      image,
      ...portraitSpriteRect('emotion', index),
      0,
      0,
      surface.width,
      surface.height,
    )
  }
}
