import { probeVideoAudioStream, withVideoEngine } from '@/lib/media/video/engine'
import {
  isMainClip,
  clipDuration,
  clipHidden,
  clipMuted,
  editDuration,
  previewDuration,
  projectSize,
  EDIT_FRAME_RATE,
} from '@/components/video-editor/utils/timeline'
import { cubeFile, hasGrade } from '@/components/video-editor/utils/color-grade'
import { videoBounds } from '@/components/video-editor/utils/preview-geometry'
import {
  CLIP_SATURATION_LUMINANCE,
  clipColorFactors,
} from '@/components/video-editor/utils/clip-appearance'
import { audioEnvelope } from '@/components/video-editor/utils/audio-envelope'
import { visualLayers } from '@/components/video-editor/utils/timeline-tracks'
import { composeTransitions, needsFlashMask } from './export-transitions'
import { appendVideoOverlays, type VideoOverlay } from '../utils/export-video-overlays'
import { exportTextOverlays } from './export-text-overlays'
import type {
  MediaClip,
  VideoEditDocument,
  VideoEditorExportSettings,
} from '@/components/video-editor/types'

function tempo(speed: number): string {
  if (speed === 1) return 'anull'
  // 单级低于 0.5 无法编码，高于 2 会跳过采样。按倍频分段保留声音。
  if (speed < 0.5) return `atempo=0.5,${tempo(speed / 0.5)}`
  if (speed > 2) return `atempo=2,${tempo(speed / 2)}`
  return `atempo=${speed}`
}
export function audioFilters(clip: MediaClip) {
  const duration = clipDuration(clip)
  if (clip.fadeRange && (clip.fadeIn > 0 || clip.fadeOut > 0)) {
    const envelope = audioEnvelope(clip)
    const position = `(t*${envelope.rate}+${envelope.offset})`
    const fadeIn = envelope.fadeIn > 0 ? `min(1,max(0,${position}/${envelope.fadeIn}))` : '1'
    const fadeOut =
      envelope.fadeOut > 0
        ? `min(1,max(0,(${envelope.duration}-${position})/${envelope.fadeOut}))`
        : '1'
    return `${tempo(clip.speed)},asetpts=PTS-STARTPTS,aeval='val(ch)*${clip.muted ? 0 : clip.volume}*${fadeIn}*${fadeOut}':c=same,apad,atrim=duration=${duration},asetpts=PTS-STARTPTS`
  }
  return [
    tempo(clip.speed),
    `volume=${clip.muted ? 0 : clip.volume}`,
    ...(clip.fadeIn > 0 ? [`afade=t=in:d=${Math.min(clip.fadeIn, duration)}`] : []),
    ...(clip.fadeOut > 0
      ? [
          `afade=t=out:st=${Math.max(0, duration - clip.fadeOut)}:d=${Math.min(clip.fadeOut, duration)}`,
        ]
      : []),
    'apad',
    `atrim=duration=${duration}`,
    'asetpts=PTS-STARTPTS',
  ].join(',')
}

function clipAppearanceFilters(
  clip: Pick<MediaClip, 'opacity' | 'colorAdjustment'>,
  name = 'grade',
) {
  const { brightness, contrast, saturation } = clipColorFactors(clip.colorAdjustment)
  const opacity = clip.opacity ?? 1
  const c = clip.colorAdjustment
  const texture = Boolean(c?.vignette || c?.grain || c?.sharpen)
  const spatial = texture || hasGrade(c)
  const filters: string[] = []
  if (brightness !== 1 || contrast !== 1) {
    // 在 RGB 空间按预览的顺序应用曝光、对比度，再调整饱和度。
    const tone = `'clip((clip(val*${brightness},0,maxval)-maxval/2)*${contrast}+maxval/2,0,maxval)'`
    filters.push(`lutrgb=r=${tone}:g=${tone}:b=${tone}`)
  }
  if (saturation !== 1 || (opacity !== 1 && !spatial)) {
    const channels = ['r', 'g', 'b']
    const matrix = channels.flatMap((out, row) =>
      channels.map((input, column) => {
        const value =
          (row === column ? saturation : 0) + (1 - saturation) * CLIP_SATURATION_LUMINANCE[column]
        return `${out}${input}=${value}`
      }),
    )
    filters.push(`colorchannelmixer=${matrix.join(':')}:aa=${spatial ? 1 : opacity}`)
  }
  if (c) {
    // 暗角会丢弃透明通道，纹理处理只应影响颜色。每个叠加片段独立保留原始遮罩。
    if (texture)
      filters.push(
        `split[${name}-rgb][${name}-a];[${name}-a]alphaextract[${name}-mask];[${name}-rgb]format=rgb24`,
      )
    if (c.sharpen && c.formulaVersion === 1)
      filters.push('format=yuv444p', 'unsharp=5:5:' + c.sharpen / 100)
    if (hasGrade(c)) filters.push(`lut3d=file=${name}.cube:interp=trilinear`)
    if (c.vignette)
      filters.push(
        'vignette=angle=' +
          Math.abs(c.vignette) * 0.009 +
          ':mode=' +
          (c.vignette > 0 ? 'forward' : 'backward'),
      )
    if (c.grain)
      filters.push('format=yuv444p', 'noise=c0s=' + Math.round(c.grain * 0.85) + ':c0f=u')
    if (c.sharpen && c.formulaVersion !== 1) filters.push('unsharp=3:3:' + c.sharpen / 100)
    if (texture)
      filters.push(`format=yuv444p[${name}-graded];[${name}-graded][${name}-mask]alphamerge`)
    if (opacity !== 1 && spatial) filters.push('format=rgba', 'colorchannelmixer=aa=' + opacity)
  }
  return filters.length ? `,format=rgba,${filters.join(',')}` : ''
}

export function videoFilter(
  clip: MediaClip,
  size: { width: number; height: number },
  hidden = false,
  frameRate = EDIT_FRAME_RATE,
  mask = false,
) {
  const bounds = videoBounds(clip, size.width, size.height)
  const width = Math.max(2, Math.round(bounds.width / 2) * 2)
  const height = Math.max(2, Math.round(bounds.height / 2) * 2)
  const length = clipDuration(clip)
  const still = clip.source.kind === 'image'
  const timing = still
    ? 'trim=end_frame=1,setpts=PTS-STARTPTS'
    : `setpts=(PTS-STARTPTS)/${clip.speed}`
  const repeat = still ? `,tpad=stop_mode=clone:stop_duration=${length}` : ''
  const appearance = clipAppearanceFilters(clip)
  const background = mask ? 'black@0' : 'black'
  const format = mask ? ',format=rgba' : ''
  const base = `[0:v]${timing},scale=${width}:${height},setsar=1,fps=${frameRate}${repeat}${appearance}[scaled];color=c=${background}:s=${size.width}x${size.height}:r=${frameRate}:d=${length}${format}[bg];[bg][scaled]overlay=x=${Math.round(bounds.x)}:y=${Math.round(bounds.y)}:shortest=1`
  // 只有闪白需要逐像素区分透明区域和黑色内容。将遮罩临时保存在同一分段的第二个视频流。
  if (mask)
    return `${base}:format=rgb,format=gbrap,split[picture][opacity];[picture]premultiply=inplace=1:planes=7,format=yuv420p[v];[opacity]alphaextract,format=yuv420p[mask]`
  return `${base}${hidden ? ',drawbox=x=0:y=0:w=iw:h=ih:color=black:t=fill' : ''},format=yuv420p[v]`
}

export async function exportEdit(
  doc: VideoEditDocument,
  signal: AbortSignal,
  onProgress: (progress: number) => void,
  settings: VideoEditorExportSettings = {
    resolution: doc.resolution ?? 1080,
    format: 'mp4',
  },
) {
  const videos = doc.clips.filter(isMainClip)
  const duration = previewDuration(doc)
  if (!duration) throw new Error('No video')
  const extend = duration > editDuration(doc) + 1e-7
  const outputFile = `output.${settings.format}`
  const webm = settings.format === 'webm'
  const mimeType = {
    webm: 'video/webm',
    mov: 'video/quicktime',
    mp4: 'video/mp4',
  }[settings.format]
  const size = projectSize(doc, settings.resolution)
  const frameRate = settings.frameRate ?? doc.frameRate ?? EDIT_FRAME_RATE
  const blob = await withVideoEngine(
    videos[0]?.source.url,
    signal,
    async (ffmpeg, engineSignal) => {
      const exec = async (args: string[], onTime?: (seconds: number) => void) => {
        const progress = ({ time }: { time: number }) => onTime?.(time / 1e6)
        if (onTime) ffmpeg.on('progress', progress)
        try {
          const code = await ffmpeg.exec(['-y', ...args], 900_000, {
            signal: engineSignal,
          })
          engineSignal.throwIfAborted()
          if (code !== 0) throw new Error('Video composition failed')
        } finally {
          if (onTime) ffmpeg.off('progress', progress)
        }
      }
      const fetchInput = async (url: string, name: string) => {
        const response = await fetch(url, { signal: engineSignal })
        if (!response.ok) throw new Error('Media fetch failed')
        await ffmpeg.writeFile(name, new Uint8Array(await response.arrayBuffer()), {
          signal: engineSignal,
        })
      }
      // Sequential normalization bounds decoded media memory and handles mixed dimensions/codecs.
      let loadedUrl = videos[0]?.source.url
      let completedDuration = 0
      const inputDuration = videos.reduce((sum, clip) => sum + clipDuration(clip), 0)
      const audioStreams = new Map<string, boolean>()
      for (const [index, clip] of videos.entries()) {
        const still = clip.source.kind === 'image'
        if (clip.source.url !== loadedUrl) {
          await fetchInput(clip.source.url, 'input')
          loadedUrl = clip.source.url
        }
        if (!still && !audioStreams.has(clip.source.url)) {
          audioStreams.set(clip.source.url, await probeVideoAudioStream(ffmpeg, engineSignal))
        }
        if (clip.colorAdjustment && hasGrade(clip.colorAdjustment))
          await ffmpeg.writeFile('grade.cube', cubeFile(clip.colorAdjustment))
        const hidden = clipHidden(doc, clip)
        const mask = !hidden && needsFlashMask(videos, index)
        const hasAudio = !still && audioStreams.get(clip.source.url)
        const length = clipDuration(clip)
        const inputs = still
          ? ['-i', 'input']
          : ['-ss', String(clip.in), '-t', String(clip.out - clip.in), '-i', 'input']
        if (!hasAudio) inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo')
        await exec(
          [
            ...inputs,
            '-filter_complex',
            `${videoFilter(clip, size, hidden, frameRate, mask)};[${hasAudio ? 0 : 1}:a]${audioFilters({ ...clip, muted: clipMuted(doc, clip) })}[a]`,
            '-map',
            '[v]',
            ...(mask ? ['-map', '[mask]'] : []),
            '-map',
            '[a]',
            '-t',
            String(length),
            '-c:v',
            'libx264',
            '-preset',
            'ultrafast',
            '-crf',
            '20',
            ...(mask ? ['-crf:v:1', '0'] : []),
            '-c:a',
            'aac',
            '-ar',
            '48000',
            '-ac',
            '2',
            `part-${index}.mp4`,
          ],
          (seconds) =>
            onProgress(
              Math.round(
                ((completedDuration + Math.min(length, Math.max(0, seconds))) / inputDuration) * 65,
              ),
            ),
        )
        completedDuration += length
        onProgress(Math.round((completedDuration / inputDuration) * 65))
      }
      if (videos.length) await ffmpeg.deleteFile('input')
      if (!videos.length) {
        // 纯音频、文字或画中画工程使用同尺寸黑底和静音基准。
        await exec([
          '-f',
          'lavfi',
          '-i',
          `color=black:s=${size.width}x${size.height}:r=${frameRate}`,
          '-f',
          'lavfi',
          '-i',
          'anullsrc=r=48000:cl=stereo',
          '-t',
          String(duration),
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-c:a',
          'aac',
          'base.mp4',
        ])
      } else if (
        extend ||
        videos.some((c) => c.gapBefore) ||
        doc.clips.some((c) => c.kind === 'video' && c.transition)
      ) {
        await composeTransitions(videos, clipHidden(doc, videos[0]), exec, frameRate)
      } else {
        await ffmpeg.writeFile('parts.txt', videos.map((_, i) => `file 'part-${i}.mp4'`).join('\n'))
        await exec(['-f', 'concat', '-safe', '0', '-i', 'parts.txt', '-c', 'copy', 'base.mp4'])
      }
      for (let i = 0; i < videos.length; i++) await ffmpeg.deleteFile(`part-${i}.mp4`)
      onProgress(70)
      const args = ['-i', 'base.mp4']
      const filters: string[] = []
      let inputIndex = 1
      let videoLabel = '0:v'
      const audioLabels = ['[0:a]']
      if (extend && videos.length) {
        const frames = Math.ceil(duration * frameRate - 1e-7)
        filters.push(`[0:v]tpad=stop=-1:color=black,trim=end_frame=${frames}[extended]`)
        videoLabel = 'extended'
        if (!settings.mute) {
          filters.push(`[0:a]apad,atrim=duration=${duration}[extendedAudio]`)
          audioLabels[0] = '[extendedAudio]'
        }
      }
      let textStream = 0
      const gradeIndices = new Map(doc.colorClips?.map((grade, i) => [grade, i]))
      for (const layer of visualLayers(doc)) {
        if (layer.kind === 'color') {
          for (const grade of layer.grades) {
            if (grade.start >= duration) continue
            const name = 'track-grade-' + gradeIndices.get(grade)
            const appearance = clipAppearanceFilters(grade, name)
            if (!appearance) continue
            if (hasGrade(grade.colorAdjustment))
              await ffmpeg.writeFile(name + '.cube', cubeFile(grade.colorAdjustment))
            filters.push(
              `[${videoLabel}]split[${name}-base][${name}-src]`,
              `[${name}-src]null${appearance}[${name}-effect]`,
              `[${name}-base][${name}-effect]overlay=enable='gte(t,${grade.start})*lt(t,${grade.start + grade.duration})'[${name}]`,
            )
            videoLabel = name
          }
          continue
        }
        if (layer.kind === 'text') {
          const overlays = await exportTextOverlays(
            ffmpeg,
            layer.clips,
            duration,
            frameRate,
            textStream++,
            size,
            engineSignal,
          )
          const output = 'titles' + inputIndex
          args.push('-f', 'concat', '-safe', '0', '-i', overlays)
          filters.push(
            `[${videoLabel}][${inputIndex}:v]overlay=0:0:eof_action=pass:repeatlast=0[${output}]`,
          )
          videoLabel = output
          inputIndex++
          continue
        }
        const track = layer.clips
        if (!track[0].overlay) continue
        const layers: VideoOverlay[] = []
        for (const clip of track) {
          if (clip.start - (clip.transition?.duration ?? 0) / 2 >= duration) continue
          const still = clip.source.kind === 'image'
          const file = 'layer-' + inputIndex
          await fetchInput(clip.source.url, file)
          if (still)
            args.push(
              '-loop',
              '1',
              '-framerate',
              String(frameRate),
              '-t',
              String(clipDuration(clip)),
            )
          else args.push('-ss', String(clip.in), '-t', String(clip.out - clip.in))
          args.push('-i', file)
          if (!clipHidden(doc, clip)) {
            const lut = file + '.cube'
            if (clip.colorAdjustment && hasGrade(clip.colorAdjustment))
              await ffmpeg.writeFile(lut, cubeFile(clip.colorAdjustment))
            layers.push({
              clip,
              index: inputIndex,
              appearance: clipAppearanceFilters(clip, file),
            })
          }
          if (!settings.mute && !still && clip.start < duration && !clipMuted(doc, clip)) {
            if (!audioStreams.has(clip.source.url))
              audioStreams.set(
                clip.source.url,
                await probeVideoAudioStream(ffmpeg, engineSignal, file),
              )
            if (audioStreams.get(clip.source.url)) {
              filters.push(
                `[${inputIndex}:a]${audioFilters(clip)},adelay=${Math.round(clip.start * 1000)}:all=1[a${inputIndex}]`,
              )
              audioLabels.push('[a' + inputIndex + ']')
            }
          }
          inputIndex++
        }
        videoLabel = appendVideoOverlays(filters, layers, size, frameRate, videoLabel)
      }
      const audioFiles = new Map<string, string>()
      for (const clip of doc.clips) {
        if (
          settings.mute ||
          clip.kind !== 'audio' ||
          clip.start >= duration ||
          clipHidden(doc, clip) ||
          clipMuted(doc, clip)
        )
          continue
        let name = audioFiles.get(clip.source.url)
        if (!name) {
          name = `audio-${inputIndex}`
          await fetchInput(clip.source.url, name)
          audioFiles.set(clip.source.url, name)
        }
        args.push('-ss', String(clip.in), '-t', String(clip.out - clip.in), '-i', name)
        const label = `a${inputIndex}`
        filters.push(
          `[${inputIndex}:a]${audioFilters(clip)},adelay=${Math.round(clip.start * 1000)}:all=1[${label}]`,
        )
        audioLabels.push(`[${label}]`)
        inputIndex++
      }
      if (!settings.mute)
        filters.push(
          `${audioLabels.join('')}amix=inputs=${audioLabels.length}:duration=first:normalize=0,alimiter=limit=0.95:latency=1[aout]`,
        )
      if (filters.length) args.push('-filter_complex', filters.join(';'))
      args.push('-map', videoLabel === '0:v' ? '0:v' : `[${videoLabel}]`)
      if (settings.mute) args.push('-an')
      else
        args.push('-map', '[aout]', '-c:a', webm ? 'opus' : 'aac', '-b:a', webm ? '128k' : '192k')
      // 当前 WASM 构建同时编码 VP8 和 libopus 时提交音频帧失败，使用内置 Opus 编码器。
      if (webm && !settings.mute) args.push('-strict', '-2', '-ar', '48000', '-ac', '2')
      args.push('-t', String(duration), '-c:v')
      if (webm)
        args.push(
          'libvpx',
          '-deadline',
          'realtime',
          '-cpu-used',
          '6',
          '-b:v',
          String(Math.round(Math.max(256000, (4200000 * size.width * size.height) / 2073600))),
          '-crf',
          '10',
          '-pix_fmt',
          'yuv420p',
        )
      else if (videoLabel === '0:v') args.push('copy')
      else args.push('libx264', '-preset', 'ultrafast', '-crf', '20', '-pix_fmt', 'yuv420p')
      if (!webm) args.push('-movflags', '+faststart')
      args.push(outputFile)
      await exec(args, (seconds) =>
        onProgress(Math.max(70, Math.min(99, 70 + Math.round((seconds / duration) * 29)))),
      )
      const data = await ffmpeg.readFile(outputFile, 'binary', {
        signal: engineSignal,
      })
      if (typeof data === 'string' || data.byteLength === 0) throw new Error('Empty output')
      return new Blob([new Uint8Array(data)], { type: mimeType })
    },
  )
  return { blob, ...size }
}
