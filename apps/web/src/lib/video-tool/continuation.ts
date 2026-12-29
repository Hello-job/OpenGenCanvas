import { sessionFetch } from '@opengencanvas/client/services/api/session-fetch'
import { withVideoEngine } from '@/lib/media/video/engine'
import type { components } from '@opengencanvas/contracts'
type VideoAsset = components['schemas']['VideoAsset']
export async function joinContinuation(
  source: VideoAsset,
  continuation: VideoAsset,
  signal: AbortSignal,
) {
  return withVideoEngine(source.url, signal, async (engine, active) => {
    const reply = await sessionFetch(continuation.url, {
      signal: active,
      credentials: 'same-origin',
    })
    if (!reply.ok) throw new Error('续片读取失败')
    await engine.writeFile('continuation', new Uint8Array(await reply.arrayBuffer()), {
      signal: active,
    })
    const scale = Math.min(1, 1920 / Math.max(source.width, source.height))
    const dims = [source.width, source.height]
      .map((n) => Math.max(2, Math.round((n * scale) / 2) * 2))
      .join(':')
    const filter = `scale=${dims}:force_original_aspect_ratio=decrease,pad=${dims}:(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30`
    for (const file of ['input', 'continuation']) {
      const audio =
        (await engine.exec(['-i', file, '-map', '0:a:0', '-t', '0.01', '-f', 'null', '-'], 10000, {
          signal: active,
        })) === 0
      const args = [
        '-i',
        file,
        ...(audio ? [] : ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']),
        '-map',
        '0:v:0',
        '-map',
        audio ? '0:a:0' : '1:a:0',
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
        '-af',
        'apad',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-c:a',
        'aac',
        '-shortest',
        file + '.mp4',
      ]
      if ((await engine.exec(args, 900000, { signal: active })) !== 0)
        throw new Error('片段编码失败')
    }
    await engine.writeFile(
      'segments.txt',
      new TextEncoder().encode("file 'input.mp4'\nfile 'continuation.mp4'\n"),
      { signal: active },
    )
    if (
      (await engine.exec(
        [
          '-f',
          'concat',
          '-safe',
          '0',
          '-i',
          'segments.txt',
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          'joined.mp4',
        ],
        120000,
        { signal: active },
      )) !== 0
    )
      throw new Error('视频拼接失败')
    const bytes = await engine.readFile('joined.mp4', 'binary', { signal: active })
    if (typeof bytes === 'string' || !bytes.length) throw new Error('拼接结果为空')
    return new Blob([new Uint8Array(bytes)], { type: 'video/mp4' })
  })
}
