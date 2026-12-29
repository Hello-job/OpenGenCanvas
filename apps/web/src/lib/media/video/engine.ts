import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
// Worker and WASM assets are served by this app, not a runtime CDN.
import coreURL from '@ffmpeg/core?url'
import wasmURL from '@ffmpeg/core/wasm?url'
import type { FFmpeg } from '@ffmpeg/ffmpeg'

export async function withVideoEngine<T>(
  source: string | Blob | undefined,
  signal: AbortSignal,
  run: (engine: FFmpeg, signal: AbortSignal) => Promise<T>,
): Promise<T> {
  signal.throwIfAborted()
  const { FFmpeg } = await import('@ffmpeg/ffmpeg')
  signal.throwIfAborted()
  const engine = new FFmpeg()
  const controller = new AbortController()
  const abort = () => {
    controller.abort()
    engine.terminate()
  }
  signal.addEventListener('abort', abort, { once: true })
  const timeout = setTimeout(abort, 120_000)
  try {
    await engine.load({ coreURL, wasmURL }, { signal: controller.signal })
    if (source !== undefined) {
      const blob =
        typeof source === 'string'
          ? await sessionFetch(source, {
              signal: controller.signal,
              credentials: 'same-origin',
              cache: 'no-store',
            }).then((r) => {
              if (!r.ok) throw new Error('视频读取失败')
              return r.blob()
            })
          : source
      await engine.writeFile('input', new Uint8Array(await blob.arrayBuffer()), {
        signal: controller.signal,
      })
    }
    clearTimeout(timeout)
    return await run(engine, controller.signal)
  } finally {
    clearTimeout(timeout)
    controller.abort()
    signal.removeEventListener('abort', abort)
    engine.terminate()
  }
}
export async function normalizeVideo(file: File, signal: AbortSignal): Promise<Blob> {
  if (file.type === 'video/mp4' || /\.(mp4|m4v)$/i.test(file.name)) return file
  return withVideoEngine(file, signal, async (engine, active) => {
    const result = await engine.exec(
      [
        '-i',
        'input',
        '-map',
        '0:v:0',
        '-map',
        '0:a:0?',
        '-vf',
        'pad=ceil(iw/2)*2:ceil(ih/2)*2',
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
        'output.mp4',
      ],
      900_000,
      { signal: active },
    )
    if (result !== 0) throw new Error('视频转换失败，请使用可播放的 MP4、MOV 或 WebM')
    const data = await engine.readFile('output.mp4', 'binary', { signal: active })
    if (typeof data === 'string' || !data.byteLength) throw new Error('视频导出为空')
    return new Blob([new Uint8Array(data)], { type: 'video/mp4' })
  })
}

export async function probeVideoAudioStream(ffmpeg: FFmpeg, signal: AbortSignal, input = 'input') {
  let missingAudio = false
  const inspect = ({ message }: { message: string }) => {
    if (/Stream map .*matches no streams/i.test(message)) missingAudio = true
  }
  ffmpeg.on('log', inspect)
  try {
    // 现有 WASM 版本通过映射流探测音轨，零时长不会生成媒体文件。
    const code = await ffmpeg.exec(
      ['-hide_banner', '-i', input, '-map', '0:a:0', '-t', '0', '-c:a', 'copy', '-f', 'null', '-'],
      30_000,
      { signal },
    )
    signal.throwIfAborted()
    if (code === 0) return true
    if (missingAudio) return false
    throw new Error('Audio inspection failed')
  } finally {
    ffmpeg.off('log', inspect)
  }
}
