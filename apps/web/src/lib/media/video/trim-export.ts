import type { MediaTrimRange } from '@/lib/media/trim-range'

import { withVideoEngine } from './engine'

export async function trimVideo({
  src,
  range,
  signal,
  onProgress,
  frameRate,
}: {
  src: string
  range: MediaTrimRange
  frameRate?: number
  signal: AbortSignal
  onProgress: (percent: number | null) => void
}): Promise<Blob> {
  const [start, end] = range
  if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start)
    throw new Error('裁剪区间无效')
  if (frameRate !== undefined && (!Number.isInteger(frameRate) || frameRate <= 0))
    throw new Error('导出帧率无效')
  onProgress(null)
  return withVideoEngine(src, signal, async (ffmpeg, engineSignal) => {
    onProgress(0)
    ffmpeg.on('progress', ({ time }) => {
      if (!engineSignal.aborted)
        onProgress(Math.max(0, Math.min(99, Math.floor((time / 1_000_000 / (end - start)) * 100))))
    })
    const exitCode = await ffmpeg.exec(
      [
        '-ss',
        start.toFixed(6),
        '-i',
        'input',
        '-t',
        (end - start).toFixed(6),
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        ['pad=ceil(iw/2)*2:ceil(ih/2)*2', frameRate && 'fps=' + frameRate]
          .filter(Boolean)
          .join(','),
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-pix_fmt',
        'yuv420p',
        '-c:a',
        'aac',
        '-b:a',
        '192k',
        '-movflags',
        '+faststart',
        'output.mp4',
      ],
      900_000,
      { signal: engineSignal },
    )
    if (exitCode !== 0) throw new Error('视频编码失败，请重试')
    const data = await ffmpeg.readFile('output.mp4', 'binary', {
      signal: engineSignal,
    })
    engineSignal.throwIfAborted()
    if (typeof data === 'string' || data.byteLength === 0) throw new Error('裁剪结果为空，请重试')
    onProgress(100)
    return new Blob([new Uint8Array(data)], { type: 'video/mp4' })
  })
}
