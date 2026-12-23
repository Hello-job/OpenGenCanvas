export const ORIGINAL_IMAGE_ASPECT_RATIO = 'original' as const

export type ImageToolAspectRatio = typeof ORIGINAL_IMAGE_ASPECT_RATIO | `${number}:${number}`

export type ImageToolAspectRatioOption = {
  value: ImageToolAspectRatio
  label: string
}

export const IMAGE_TOOL_ASPECT_RATIO_OPTIONS = [
  { value: ORIGINAL_IMAGE_ASPECT_RATIO, label: '原图比例' },
  { value: '1:1', label: '1:1' },
  { value: '4:3', label: '4:3' },
  { value: '3:4', label: '3:4' },
  { value: '16:9', label: '16:9' },
  { value: '9:16', label: '9:16' },
] as const satisfies readonly ImageToolAspectRatioOption[]

export function resolveImageToolAspectRatioValue(
  aspect: ImageToolAspectRatio,
  originalRatio: number,
) {
  if (aspect === ORIGINAL_IMAGE_ASPECT_RATIO) return originalRatio || 1

  const [width, height] = aspect.split(':').map(Number)
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return originalRatio || 1
  }
  return width / height
}
