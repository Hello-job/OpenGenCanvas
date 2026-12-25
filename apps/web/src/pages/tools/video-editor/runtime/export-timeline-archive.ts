import { strToU8, zipSync } from 'fflate'
import { clipDuration, clipHidden, timelineRows } from '@/components/video-editor/utils/timeline'
import { cubeFile, hasGrade } from '@/components/video-editor/utils/color-grade'
import type { TextClip, VideoEditDocument } from '@/components/video-editor/types'
import { withVideoEngine } from '@/lib/media/video/engine'
import { videoRate, type ProbeStream, type VideoRate } from '../utils/export-media-rate'
import { premiereXml } from '../utils/export-premiere'
import { relinkPage } from '../utils/export-xml-relink'

export type TimelineExportFormat =
  | 'xml'
  | 'materials'
  | 'jianying'
  | 'resolve'
  | 'premiere'
  | 'final-cut'

function srtTime(seconds: number) {
  const ms = Math.round(seconds * 1000)
  const pad = (value: number) => String(value).padStart(2, '0')
  return `${pad(Math.floor(ms / 3600000))}:${pad(Math.floor(ms / 60000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${String(ms % 1000).padStart(3, '0')}`
}

const extensions: Record<string, string> = {
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
  'audio/mpeg': 'mp3',
  'audio/mp4': 'm4a',
  'audio/wav': 'wav',
  'audio/x-wav': 'wav',
  'audio/ogg': 'ogg',
  'audio/flac': 'flac',
  'audio/aac': 'aac',
  'audio/webm': 'webm',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'image/avif': 'avif',
}

export async function exportTimeline(
  doc: VideoEditDocument,
  name: string,
  format: TimelineExportFormat,
  readme: string,
  signal: AbortSignal,
) {
  const files: Record<string, Uint8Array> = {}
  const paths = new Map<string, string>()
  const videoRates = new Map<string, VideoRate>()
  const audioSources = new Map<string, { channels: number; sampleRate: number }>()
  const manifest: { id: string; label: string; packedPath: string }[] = []
  for (const clip of doc.clips) {
    if (clip.kind === 'text' || paths.has(clip.source.url)) continue
    signal.throwIfAborted()
    const { source } = clip
    const response = await fetch(source.url, { signal })
    if (!response.ok) throw new Error(`Media download failed (${response.status})`)
    const bytes = new Uint8Array(await response.arrayBuffer())
    const mime = response.headers.get('content-type')?.split(';')[0] ?? ''
    if (!bytes.length || mime.startsWith('text/')) throw new Error('Invalid media')
    const ext =
      extensions[mime] ?? source.url.split(/[?#]/)[0].match(/\.([a-z0-9]{1,8})$/i)?.[1] ?? 'bin'
    const path = `Resources/media-${paths.size + 1}.${ext}`
    paths.set(source.url, path)
    manifest.push({ id: source.id, label: source.label, packedPath: path })
    if (source.kind !== 'image' && format !== 'materials') {
      const url = URL.createObjectURL(new Blob([bytes], { type: mime }))
      try {
        const streams = await withVideoEngine(url, signal, async (engine, engineSignal) => {
          // 当前 WASM 核心成功写出结果时也会返回 -1，以实际输出文件为准。
          await engine.ffprobe(
            [
              '-v',
              'error',
              '-show_entries',
              'stream=codec_type,channels,sample_rate,avg_frame_rate,r_frame_rate,nb_frames',
              '-of',
              'json',
              'input',
              '-o',
              'streams.json',
            ],
            30000,
            { signal: engineSignal },
          )
          const data = await engine.readFile('streams.json', 'utf8', {
            signal: engineSignal,
          })
          if (typeof data !== 'string') throw new Error('Invalid probe output')
          const result: { streams: ProbeStream[] } = JSON.parse(data)
          return result.streams
        })
        // 音乐文件可能把专辑封面作为视频流，不应用它的时基计算音频长度。
        if (source.kind === 'video') {
          const video = streams.find((s) => s.codec_type === 'video')
          const rate = video && videoRate(video)
          if (rate) videoRates.set(path, rate)
        }
        const stream = streams.find((s) => s.codec_type === 'audio')
        if (stream)
          audioSources.set(path, {
            channels: stream.channels,
            sampleRate: Number(stream.sample_rate),
          })
      } finally {
        URL.revokeObjectURL(url)
      }
    }
    files[path] = bytes
  }
  signal.throwIfAborted()
  const local = {
    ...doc,
    importedSources: undefined,
    clips: doc.clips.map((clip) =>
      clip.kind === 'text'
        ? clip
        : {
            ...clip,
            source: { ...clip.source, url: paths.get(clip.source.url)! },
          },
    ),
  }
  if (format === 'xml' || format === 'premiere' || format === 'resolve') {
    const xml = premiereXml(local, name, audioSources, videoRates)
    files['timeline.xml'] = strToU8(xml)
    files['relink.html'] = strToU8(relinkPage(xml))
  } else if (format === 'final-cut') {
    const { finalCutXml } = await import('../utils/export-final-cut')
    files['timeline.fcpxml'] = strToU8(finalCutXml(local, name, audioSources, videoRates))
  } else if (format === 'jianying') {
    const { jianyingDraftFiles } = await import('../utils/export-jianying')
    for (const [path, content] of Object.entries(jianyingDraftFiles(local, name, audioSources)))
      files[path] = strToU8(content)
  }
  files['asset_manifest.json'] = strToU8(JSON.stringify(manifest, null, 2))
  files['timeline.json'] = strToU8(JSON.stringify(local, null, 2))
  files['README.txt'] = strToU8(readme)
  // 调色表独立于剪辑软件的效果插件。多个片段使用同一组参数时只打包一份。
  const luts = new Map<string, string>()
  const grades = []
  for (const clip of [...local.clips, ...(local.colorClips ?? [])]) {
    if ('kind' in clip && clip.kind !== 'video') continue
    const adjustment = clip.colorAdjustment
    if (!adjustment || !hasGrade(adjustment)) continue
    const key = JSON.stringify(adjustment)
    let path = luts.get(key)
    if (!path) {
      path = `LUTs/grade-${luts.size + 1}.cube`
      files[path] = strToU8(cubeFile(adjustment))
      luts.set(key, path)
    }
    grades.push({
      clipId: clip.id,
      start: clip.start,
      duration: 'kind' in clip ? clipDuration(clip) : clip.duration,
      path,
    })
  }
  if (grades.length) files['LUTs/grades.json'] = strToU8(JSON.stringify(grades, null, 2))
  let index = 0
  for (const row of timelineRows(local)) {
    const cues = row.clips
      .filter(
        (clip): clip is TextClip =>
          clip.kind === 'text' && !clipHidden(local, clip) && Boolean(clip.text.trim()),
      )
      .sort((a, b) => a.start - b.start)
    if (!cues.length) continue
    const lines = cues.map(
      (cue, i) =>
        `${i + 1}\r\n${srtTime(cue.start)} --> ${srtTime(cue.start + cue.duration)}\r\n${cue.text.trim().replace(/\r?\n+/g, '\r\n')}\r\n`,
    )
    files[`Captions/track-${++index}.srt`] = strToU8(lines.join('\r\n'))
  }
  signal.throwIfAborted()
  // 媒体本身已经压缩，直接存储，避免重复压缩视频。
  return zipSync(files, { level: 0 })
}
