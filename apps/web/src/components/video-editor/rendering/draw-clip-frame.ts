import { CLIP_SATURATION_LUMINANCE, clipColorFactors } from '../utils/clip-appearance'
import { gradeCube, gradePixels, hasGrade, needsPixels } from '../utils/color-grade'
import { videoBounds } from '../utils/preview-geometry'
import { createGradeRenderer } from './webgl-grade'
import type { ClipColorAdjustment, MediaClip } from '../types'

export function createClipFramePainter() {
  const cubes = new WeakMap<NonNullable<MediaClip['colorAdjustment']>, Float32Array>()
  let scratch: HTMLCanvasElement | undefined
  let pixels: CanvasRenderingContext2D | undefined

  let gpu: ReturnType<typeof createGradeRenderer> | undefined
  const paint = (
    context: CanvasRenderingContext2D,
    media: HTMLVideoElement | HTMLImageElement,
    clip: MediaClip,
    width: number,
    height: number,
  ) => {
    const bounds = videoBounds(clip, width, height)
    if (clip.opacity === undefined && !clip.colorAdjustment) {
      context.drawImage(media, bounds.x, bounds.y, bounds.width, bounds.height)
      return
    }
    context.save()
    context.globalAlpha = clip.opacity ?? 1
    if (!clip.colorAdjustment) {
      context.drawImage(media, bounds.x, bounds.y, bounds.width, bounds.height)
      context.restore()
      return
    }
    grade(context, media, clip.colorAdjustment, bounds, width, height)
    context.restore()
  }
  const grade = (
    context: CanvasRenderingContext2D,
    media: HTMLVideoElement | HTMLImageElement | HTMLCanvasElement,
    color: ClipColorAdjustment,
    bounds: ReturnType<typeof videoBounds>,
    width: number,
    height: number,
  ) => {
    if ((hasGrade(color) || color.formulaVersion === 1) && !cubes.has(color))
      cubes.set(color, gradeCube(color))
    if ((color.formulaVersion === 1 || color.lut) && needsPixels(color)) {
      if (gpu === undefined) gpu = createGradeRenderer()
      // 只渲染实际需要的预览尺寸。画面外的平移与缩放由输出画布负责。
      const factor = Math.min(1, width / bounds.width, height / bounds.height)
      const frame = gpu?.draw(
        media,
        Math.max(1, Math.round(bounds.width * factor)),
        Math.max(1, Math.round(bounds.height * factor)),
        color,
        cubes.get(color)!,
      )
      if (frame) {
        context.drawImage(frame, bounds.x, bounds.y, bounds.width, bounds.height)
        return
      }
    }
    const { brightness, contrast, saturation } = clipColorFactors(color)
    if (!needsPixels(color) && typeof context.filter === 'string') {
      context.filter = `brightness(${brightness}) contrast(${contrast}) saturate(${saturation})`
      context.drawImage(media, bounds.x, bounds.y, bounds.width, bounds.height)
      return
    }

    scratch ??= document.createElement('canvas')
    pixels ??= scratch.getContext('2d', { willReadFrequently: true })!
    if (scratch.width !== width) scratch.width = width
    if (scratch.height !== height) scratch.height = height
    pixels.clearRect(0, 0, width, height)
    pixels.drawImage(media, bounds.x, bounds.y, bounds.width, bounds.height)
    const frame = pixels.getImageData(0, 0, width, height)
    const { data } = frame
    const [luminanceR, luminanceG, luminanceB] = CLIP_SATURATION_LUMINANCE
    const mid = 127.5
    const tone = (value: number) =>
      Math.max(0, Math.min(255, (Math.min(255, value * brightness) - mid) * contrast + mid))
    for (let i = 0; i < data.length; i += 4) {
      if (!data[i + 3]) continue
      const r = tone(data[i])
      const g = tone(data[i + 1])
      const b = tone(data[i + 2])
      const gray = (r * luminanceR + g * luminanceG + b * luminanceB) * (1 - saturation)
      data[i] = r * saturation + gray
      data[i + 1] = g * saturation + gray
      data[i + 2] = b * saturation + gray
    }

    if (needsPixels(color)) {
      gradePixels(frame, color, cubes.get(color), bounds)
    }
    pixels.putImageData(frame, 0, 0)
    context.drawImage(scratch, 0, 0)
  }
  return Object.assign(paint, {
    gradeFrame(context: CanvasRenderingContext2D, color: ClipColorAdjustment) {
      const { width, height } = context.canvas
      context.save()
      context.globalCompositeOperation = 'copy'
      grade(context, context.canvas, color, { x: 0, y: 0, width, height }, width, height)
      context.restore()
    },
    dispose() {
      gpu?.dispose()
    },
  })
}
