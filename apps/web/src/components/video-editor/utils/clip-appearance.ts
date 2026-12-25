import type { ClipColorAdjustment } from '../types'

export const NEUTRAL_CLIP_COLOR: ClipColorAdjustment = {
  exposure: 0,
  contrast: 0,
  saturation: 0,
}

export const CLIP_SATURATION_LUMINANCE = [0.213, 0.715, 0.072]

export function clipColorFactors(adjustment?: ClipColorAdjustment) {
  // 新版已把基础参数烘入同一张查找表，不能再叠加旧的 CSS/FFmpeg 滤镜。
  const { exposure, contrast, saturation } =
    adjustment?.formulaVersion === 1 || adjustment?.lut
      ? NEUTRAL_CLIP_COLOR
      : (adjustment ?? NEUTRAL_CLIP_COLOR)
  return {
    brightness: 2 ** exposure,
    contrast: 1 + contrast / 100,
    saturation: 1 + saturation / 100,
  }
}
