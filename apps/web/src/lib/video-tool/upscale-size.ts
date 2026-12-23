export type UpscaleResolution = '2K' | '4K'

function scaleFactor(width: number, height: number, resolution: UpscaleResolution) {
  if (![width, height].every((n) => Number.isFinite(n) && n > 0)) return 0
  const [long, short] = resolution === '4K' ? [3840, 2160] : [2560, 1440]
  return Math.min(long / Math.max(width, height), short / Math.min(width, height))
}

export function upscaleIssue(width: number, height: number, resolution: UpscaleResolution) {
  const factor = scaleFactor(width, height, resolution)
  if (!factor) return '无法读取原片的画幅'
  return factor < 1 ? '原片尺寸超出所选清晰度，请选择更高的清晰度或更换视频' : ''
}

export function upscaleSize(width: number, height: number, resolution: UpscaleResolution) {
  const factor = scaleFactor(width, height, resolution)
  if (!factor) throw new Error('无法读取原片的画幅')
  return {
    width: Math.max(2, Math.round((width * factor) / 2) * 2),
    height: Math.max(2, Math.round((height * factor) / 2) * 2),
  }
}
