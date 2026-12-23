import type { FFmpeg } from '@ffmpeg/ffmpeg'

type VideoTrack = {
  width: number
  height: number
  sample_aspect_ratio?: string
  duration?: string
  side_data_list?: { rotation?: number }[]
}

export async function inspectVideo(engine: FFmpeg, file: string, signal: AbortSignal) {
  const metadata = file + '.json'
  // The bundled WASM ffprobe returns -1 even after writing a complete report.
  await engine.ffprobe(
    [
      '-v',
      'error',
      '-select_streams',
      'v:0',
      '-show_entries',
      'format=duration:stream=width,height,duration,sample_aspect_ratio:stream_side_data=rotation',
      '-of',
      'json',
      '-o',
      metadata,
      file,
    ],
    30000,
    { signal },
  )
  signal.throwIfAborted()
  let info: { format?: { duration?: string }; streams?: VideoTrack[] }
  try {
    const text = await engine.readFile(metadata, 'utf8', { signal })
    info = JSON.parse(String(text))
  } catch {
    signal.throwIfAborted()
    throw new Error('无法读取视频的画幅或时长')
  }
  const stream = info.streams?.[0]
  const duration = Number(info.format?.duration)
  if (
    !stream ||
    !(stream.width > 0 && stream.height > 0 && duration > 0) ||
    !Number.isFinite(duration)
  )
    throw new Error('视频时长无效')
  const rotated = stream.side_data_list?.some((d) => Math.abs(d.rotation ?? 0) % 180 === 90)
  const [n, d] = (stream.sample_aspect_ratio ?? '').split(':').map(Number)
  const squareWidth = n > 0 && d > 0 ? (stream.width * n) / d : stream.width
  return {
    displayWidth: rotated ? stream.height : squareWidth,
    displayHeight: rotated ? squareWidth : stream.height,
    duration,
    visualDuration: Number(stream.duration) > 0 ? Number(stream.duration) : duration,
    width: rotated ? stream.height : stream.width,
    height: rotated ? stream.width : stream.height,
  }
}
