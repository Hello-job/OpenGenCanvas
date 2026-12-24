import { withVideoEngine } from '@/lib/media/video/engine'
import { readMediaAssetBytes } from '@/services/api/media-assets'
import type { MediaAsset } from '@/types/media'
export type Clip = {
  id: string
  asset: MediaAsset
  voice?: MediaAsset
  name: string
  start: number
  end: number
  mute: boolean
}

export const isStill = (asset: MediaAsset) =>
  ['image/png', 'image/jpeg', 'image/webp'].includes(asset.contentType)
export function clipDuration(clip: Clip) {
  const { asset, start, end } = clip
  if (
    (asset.contentType !== 'video/mp4' && !isStill(asset)) ||
    (clip.voice && !clip.voice.contentType.startsWith('audio/')) ||
    !Number.isFinite(start) ||
    !Number.isFinite(end) ||
    start < 0 ||
    end - start < 0.04 ||
    ('durationMs' in asset && asset.durationMs && end > asset.durationMs / 1000 + 0.02)
  )
    throw new Error(clip.name + ' 的起止时间无效')
  return end - start
}
export async function joinClips(
  clips: Clip[],
  signal: AbortSignal,
  progress: (message: string) => void,
) {
  if (!clips.length) throw new Error('请添加视频或图片片段')
  const total = clips.reduce((sum, clip) => sum + clipDuration(clip), 0)
  if (total > 600 || clips.length > 30) throw new Error('本地剪辑最多 30 段，合计 10 分钟')
  const { width, height } = clips[0].asset
  const scale = Math.min(1920 / Math.max(width, height), 1)
  const w = 2 * Math.max(1, Math.round((scale * width) / 2)),
    h = 2 * Math.max(1, Math.round((scale * height) / 2))
  return withVideoEngine(clips[0].asset.url, signal, async (engine, active) => {
    const names: string[] = []
    for (const [i, clip] of clips.entries()) {
      active.throwIfAborted()
      progress('处理片段 ' + (i + 1) + ' / ' + clips.length)
      if (i)
        await engine.writeFile('input', await readMediaAssetBytes(clip.asset), { signal: active })
      let audio = false
      const still = isStill(clip.asset)
      const dub = !clip.mute && clip.voice
      if (dub) await engine.writeFile('voice', await readMediaAssetBytes(dub), { signal: active })
      if (!clip.mute && !still && !dub) {
        const probe = await engine.ffprobe(
          [
            '-v',
            'error',
            '-select_streams',
            'a:0',
            '-show_entries',
            'stream=codec_type',
            '-of',
            'csv=p=0',
            'input',
            '-o',
            'tracks' + i,
          ],
          30000,
          { signal: active },
        )
        if (probe !== 0) throw new Error('读取音轨失败')
        audio =
          String(await engine.readFile('tracks' + i, 'utf8', { signal: active })).trim() === 'audio'
      }
      const file = 'clip' + i + '.mp4'
      const args = [
        ...(still
          ? ['-f', 'image2', '-pattern_type', 'none', '-loop', '1', '-framerate', '30']
          : ['-ss', String(clip.start)]),
        '-i',
        'input',
        ...(dub
          ? ['-i', 'voice']
          : !audio
            ? ['-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo']
            : []),
        '-t',
        String(clipDuration(clip)),
        '-map',
        '0:v:0',
        '-map',
        audio ? '0:a:0' : '1:a:0',
        '-vf',
        'scale=' +
          w +
          ':' +
          h +
          ':force_original_aspect_ratio=decrease,pad=' +
          w +
          ':' +
          h +
          ':(ow-iw)/2:(oh-ih)/2,setsar=1,fps=30',
        '-af',
        'aresample=48000,apad',
        '-ac',
        '2',
        '-ar',
        '48000',
        '-c:a',
        'aac',
        '-c:v',
        'libx264',
        '-crf',
        '20',
        '-preset',
        'ultrafast',
        '-pix_fmt',
        'yuv420p',
        file,
      ]
      if ((await engine.exec(args, 900000, { signal: active })) !== 0)
        throw new Error('视频处理失败，请缩短片段')
      names.push("file '" + file + "'")
      await engine.deleteFile('input')
      if (dub) await engine.deleteFile('voice')
    }
    progress('合并片段…')
    await engine.writeFile('list.txt', new TextEncoder().encode(names.join('\n')))
    if (
      (await engine.exec(
        [
          '-f',
          'concat',
          '-safe',
          '1',
          '-i',
          'list.txt',
          '-c',
          'copy',
          '-movflags',
          '+faststart',
          'out.mp4',
        ],
        900000,
        { signal: active },
      )) !== 0
    )
      throw new Error('合并视频失败')
    const data = await engine.readFile('out.mp4', 'binary', { signal: active })
    if (typeof data === 'string' || !data.byteLength) throw new Error('导出文件为空')
    return new Blob([new Uint8Array(data)], { type: 'video/mp4' })
  })
}
