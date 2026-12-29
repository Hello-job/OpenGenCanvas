import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { inspectVideo } from '@/lib/media/video/metadata'
import { withVideoEngine } from '@/lib/media/video/engine'
import { trimVideo } from '@/lib/media/video/trim-export'
import type { VideoAsset } from '@/types/video-tool'

type Range = readonly [number, number]

function checkRange(range: Range, duration: number) {
  const [start, end] = range
  // The service stores milliseconds, while MP4 timelines may contain finer fractions.
  if (
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end <= start ||
    start >= duration ||
    end > duration + 0.001
  )
    throw new Error('请选择原片时长以内的有效区间')
}

export async function cutVideoSelection(source: VideoAsset, range: Range, signal: AbortSignal) {
  const duration = source.durationMs
    ? source.durationMs / 1000
    : await withVideoEngine(
        source.url,
        signal,
        async (engine, active) => (await inspectVideo(engine, 'input', active)).duration,
      )
  checkRange(range, duration)
  return trimVideo({
    src: source.url,
    // Model inputs cap at 10 seconds. At 29.97 fps, 300 frames otherwise become 10.010 seconds.
    frameRate: 30,
    range: [range[0], Math.min(range[1], duration)],
    signal,
    onProgress: () => {},
  })
}

export async function replaceVideoSelection(
  source: VideoAsset,
  generated: VideoAsset,
  range: Range,
  signal: AbortSignal,
): Promise<Blob> {
  if (source.durationMs) checkRange(range, source.durationMs / 1000)
  return withVideoEngine(source.url, signal, async (engine, active) => {
    const original = await inspectVideo(engine, 'input', active)
    checkRange(range, original.duration)
    const response = await sessionFetch(generated.url, {
      signal: active,
      credentials: 'same-origin',
      cache: 'no-store',
    })
    if (!response.ok) throw new Error('生成片段读取失败')
    await engine.writeFile('replacement', new Uint8Array(await response.arrayBuffer()), {
      signal: active,
    })
    const segment = await inspectVideo(engine, 'replacement', active)
    const [start, requestedEnd] = range
    const end = Math.min(requestedEnd, original.duration)
    const speed = ((end - start) / segment.visualDuration).toFixed(9)
    const dims = original.width + ':' + original.height
    // The source drives output frame times. Re-time only the replacement and gate it on [start, end).
    const fit = `scale=${dims}:force_original_aspect_ratio=decrease,pad=${dims}:(ow-iw)/2:(oh-ih)/2`
    // Compare the main frame PTS inside overlay. The bundled overlay enable expression can lag
    // one frame at the boundary when the replacement ends before the original.
    const clock = 'round(t*1000000)'
    const inRange = `gte(${clock},${Math.round(start * 1e6)})*lt(${clock},${Math.round(end * 1e6)})`
    const filters = [
      '[0:v:0]settb=AVTB[base]',
      `[1:v:0]settb=AVTB,setpts=(PTS-STARTPTS)*${speed}+${start.toFixed(6)}/TB,${fit},setsar=1[edit]`,
      `[base][edit]overlay=x='if(${inRange},0,NAN)'[video]`,
    ].join(';')
    const status = await engine.exec(
      [
        '-i',
        'input',
        '-i',
        'replacement',
        '-filter_complex',
        filters,
        '-map',
        '[video]',
        '-map',
        '0:a?',
        '-c:a',
        'copy',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '16',
        '-pix_fmt',
        original.width % 2 || original.height % 2 ? 'yuv444p' : 'yuv420p',
        '-vsync',
        'vfr',
        '-t',
        original.duration.toFixed(6),
        '-movflags',
        '+faststart',
        'edited.mp4',
      ],
      900000,
      { signal: active },
    )
    active.throwIfAborted()
    if (status !== 0) throw new Error('选区替换失败，请检查两段视频后重试')
    const bytes = await engine.readFile('edited.mp4', 'binary', { signal: active })
    if (typeof bytes === 'string' || !bytes.length) throw new Error('导出的视频为空')
    return new Blob([new Uint8Array(bytes)], { type: 'video/mp4' })
  })
}
