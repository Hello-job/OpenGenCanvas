import { withVideoEngine } from '@/lib/media/video/engine'
export const frameRatios = ['1:1', '3:4', '4:3', '16:9', '9:16', '21:9'] as const
export type FrameRatio = (typeof frameRatios)[number]
export function frameSize(width: number, height: number, ratio: FrameRatio) {
  const [w, h] = ratio.split(':').map(Number)
  const scale = Math.max(
    1,
    Math.floor(Math.min(1920, Math.max(width, height)) / (Math.max(w, h) * 2)),
  )
  return { width: w * scale * 2, height: h * scale * 2 }
}
export async function reframeVideo(
  src: string,
  size: { width: number; height: number },
  fill: boolean,
  signal: AbortSignal,
) {
  const dims = size.width + ':' + size.height
  const filter = fill
    ? `scale=${dims}:force_original_aspect_ratio=increase,crop=${dims},setsar=1`
    : `scale=${dims}:force_original_aspect_ratio=decrease,pad=${dims}:(ow-iw)/2:(oh-ih)/2:black,setsar=1`
  return withVideoEngine(src, signal, async (engine, active) => {
    const exit = await engine.exec(
      [
        '-i',
        'input',
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        filter,
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '20',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-movflags',
        '+faststart',
        'result.mp4',
      ],
      900000,
      { signal: active },
    )
    if (exit !== 0) throw new Error('视频改画幅失败')
    const data = await engine.readFile('result.mp4', 'binary', { signal: active })
    if (typeof data === 'string' || !data.length) throw new Error('视频导出为空')
    return new Blob([new Uint8Array(data)], { type: 'video/mp4' })
  })
}
