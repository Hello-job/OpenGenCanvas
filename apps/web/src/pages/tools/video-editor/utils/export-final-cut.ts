import {
  EDIT_FRAME_RATE,
  clipDuration,
  clipHidden,
  clipMuted,
  previewDuration,
  projectSize,
  timelineRows,
} from '@/components/video-editor/utils/timeline'
import type { EditClip, MediaClip, VideoEditDocument } from '@/components/video-editor/types'
import { hexToRgb } from '@/components/video-editor/utils/color'
import type { VideoRate } from './export-media-rate'

type TimelineClip = { clip: EditClip; start: number; end: number }
type Connection = TimelineClip & { lane: number }
type SpineItem = {
  start: number
  end: number
  media?: TimelineClip
  connections: Connection[]
}

function xmlAttribute(value: string) {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

export function finalCutXml(
  doc: VideoEditDocument,
  name: string,
  audioSources: ReadonlyMap<string, { channels: number; sampleRate: number }>,
  videoRates: ReadonlyMap<string, VideoRate> = new Map(),
) {
  const { width, height } = projectSize(doc)
  const rate = doc.frameRate ?? EDIT_FRAME_RATE
  const frames = (seconds: number) => Math.round(seconds * rate)
  const time = (frame: number) => (frame % rate === 0 ? `${frame / rate}s` : `${frame}/${rate}s`)
  const rows = timelineRows(doc)
  const positions = (clips: EditClip[]): TimelineClip[] =>
    clips
      .filter((clip) => clip.kind !== 'text' || (!clipHidden(doc, clip) && clip.text.trim()))
      .map((clip) => {
        const start = frames(clip.start)
        const end = Math.max(start + 1, frames(clip.start + clipDuration(clip)))
        return { clip, start, end }
      })
      .sort((a, b) => a.start - b.start)

  const spine: SpineItem[] = []
  const connections: Connection[] = []
  let cursor = 0
  let nextVideoLane = 1
  let nextAudioLane = -1
  function addConnections(items: TimelineClip[], firstLane: number, step: 1 | -1) {
    const laneEnds: number[] = []
    for (const item of items) {
      let index = laneEnds.findIndex((end) => end <= item.start)
      if (index < 0) index = laneEnds.length
      laneEnds[index] = item.end
      connections.push({ ...item, lane: firstLane + index * step })
    }
    return firstLane + laneEnds.length * step
  }

  const [main, ...overlays] = rows
    .filter((row) => row.kind === 'video' || row.kind === 'text')
    .reverse()
  const overlappingMain: TimelineClip[] = []
  for (const item of positions(main?.clips ?? [])) {
    if (item.start < cursor) {
      overlappingMain.push(item)
      continue
    }
    if (item.start > cursor) spine.push({ start: cursor, end: item.start, connections: [] })
    spine.push({ ...item, media: item, connections: [] })
    cursor = item.end
  }
  nextVideoLane = addConnections(overlappingMain, nextVideoLane, 1)
  for (const row of overlays) nextVideoLane = addConnections(positions(row.clips), nextVideoLane, 1)
  for (const row of rows) {
    if (row.kind === 'audio')
      nextAudioLane = addConnections(positions(row.clips), nextAudioLane, -1)
  }

  let total = Math.max(cursor, frames(previewDuration(doc)))
  for (const item of connections) total = Math.max(total, item.end)
  if (total > cursor) spine.push({ start: cursor, end: total, connections: [] })

  // 叠加轨的偏移以所连接主轨片段的局部时间为基准。
  let spineIndex = 0
  for (const item of connections.sort((a, b) => a.start - b.start)) {
    while (spine[spineIndex].end <= item.start) spineIndex++
    spine[spineIndex].connections.push(item)
  }

  // 素材入点对齐原始帧，连接片段的相对距离仍使用工程帧率。
  function sourceTime(clip: MediaClip, seconds: number, offset = 0) {
    const source = videoRates.get(clip.source.url)
    if (!source) return time(frames(seconds) + offset)
    const unit = source.ntsc ? 1001 : 1
    const base = source.timebase * (source.ntsc ? 1000 : 1)
    const frame =
      seconds === clip.source.duration && source.frames !== undefined
        ? source.frames
        : Math.round((seconds * base) / unit)
    const ticks = frame * unit
    if (ticks % base === 0) return time((ticks / base) * rate + offset)
    if (!offset) return `${ticks}/${base}s`
    return `${ticks * rate + offset * base}/${base * rate}s`
  }

  const assets = new Map<string, { id: string; xml: string }>()
  function getAsset(clip: MediaClip) {
    const { source } = clip
    const existing = assets.get(source.url)
    if (existing) return existing.id
    const id = `r${assets.size + 2}`
    const label = xmlAttribute(source.label)
    const hasVideo = source.kind !== 'audio'
    const audio = audioSources.get(source.url)
    const hasAudio = Boolean(audio) || source.kind === 'audio'
    const audioProperties = audio
      ? ` audioSources="1" audioChannels="${audio.channels}" audioRate="${audio.sampleRate}"`
      : ''
    const video = videoRates.get(source.url)
    const duration = video
      ? sourceTime(clip, source.duration)
      : time(source.kind === 'image' ? 0 : Math.ceil(source.duration * rate))
    let format = ''
    if (video) {
      const frameDuration = video.ntsc ? `1001/${video.timebase * 1000}s` : `1/${video.timebase}s`
      format = `<format id="f${id}" frameDuration="${frameDuration}" width="${source.width}" height="${source.height}"/>`
    }
    const url = source.url.split('/').map(encodeURIComponent).join('/')
    assets.set(source.url, {
      id,
      xml: `${format}<asset id="${id}" name="${label}" start="0s" duration="${duration}"${video ? ` format="f${id}"` : ''} hasVideo="${Number(hasVideo)}" hasAudio="${Number(hasAudio)}"${audioProperties}><media-rep kind="original-media" src="./${url}"/></asset>`,
    })
    return id
  }

  const clipStart = ({ clip }: TimelineClip, offset = 0) =>
    clip.kind === 'text' || clip.source.kind === 'image' || clip.speed !== 1
      ? time(offset)
      : sourceTime(clip, clip.in, offset)

  let titleCount = 0
  function storyItem(item: TimelineClip, offset: string, lane = 0, children = '') {
    const { clip } = item
    const duration = time(item.end - item.start)
    const laneAttribute = lane ? ` lane="${lane}"` : ''
    if (clip.kind === 'text') {
      const style = `ts${++titleCount}`
      const { r, g, b } = hexToRgb(clip.color)
      const color = [r / 255, g / 255, b / 255, (clip.textOpacity ?? 100) / 100].join(' ')
      const position = `${((clip.x - 0.5) * width * 100) / height} ${(0.5 - clip.y) * 100}`
      const size = (clip.fontSize * (clip.textScale ?? 100)) / 100
      const bold = clip.bold ?? (clip.fontWeight ?? 600) >= 600
      const font =
        clip.fontFamily &&
        !['sans-serif', 'serif', 'monospace', 'system-ui'].includes(clip.fontFamily)
          ? ` font="${xmlAttribute(clip.fontFamily)}"`
          : ''
      return `<title ref="titleEffect"${laneAttribute} offset="${offset}" duration="${duration}" start="0s"><text><text-style ref="${style}">${xmlAttribute(clip.text)}</text-style></text><text-style-def id="${style}"><text-style${font} fontSize="${size}" fontColor="${color}" bold="${Number(bold)}" italic="${Number(Boolean(clip.italic))}" alignment="${clip.align ?? 'center'}"/></text-style-def><adjust-transform position="${position}"/></title>`
    }
    const ref = getAsset(clip)
    const start = clipStart(item)
    const retime =
      clip.source.kind !== 'image' && clip.speed !== 1
        ? `<timeMap><timept time="0s" value="${sourceTime(clip, clip.in)}" interp="linear"/><timept time="${duration}" value="${sourceTime(clip, clip.out)}" interp="linear"/></timeMap>`
        : ''
    const muted = clipMuted(doc, clip) || clip.volume === 0
    const hidden = clipHidden(doc, clip)
    const hasAudio = audioSources.has(clip.source.url) || clip.source.kind === 'audio'
    const enabled = clip.kind === 'audio' ? !muted : !hidden || (hasAudio && !muted)
    let source = ''
    if (clip.kind === 'audio' || (hidden && hasAudio)) source = ' srcEnable="audio"'
    else if (muted && hasAudio) source = ' srcEnable="video"'
    let adjust = ''
    if (clip.kind === 'video') {
      if (clip.transform) {
        const { x, y, scale, scaleY = scale } = clip.transform
        const position = `${((x - 0.5) * width * 100) / height} ${(0.5 - y) * 100}`
        adjust += `<adjust-transform position="${position}" scale="${scale} ${scaleY}"/>`
      }
      if (clip.opacity !== undefined && clip.opacity !== 1)
        adjust += `<adjust-blend amount="${clip.opacity}"/>`
    }
    if (hasAudio && !muted) {
      const volume = `${(20 * Math.log10(clip.volume)).toFixed(3)}dB`
      let fades = ''
      if (!clip.fadeRange) {
        for (const kind of ['fadeIn', 'fadeOut'] as const) {
          const length = Math.min(item.end - item.start, frames(clip[kind]))
          if (length > 0) fades += `<${kind} type="linear" duration="${time(length)}"/>`
        }
      }
      if (fades)
        adjust += `<adjust-volume amount="${volume}"><param name="amount">${fades}</param></adjust-volume>`
      else if (clip.volume !== 1) adjust += `<adjust-volume amount="${volume}"/>`
    }
    const role = clip.kind === 'audio' ? ' audioRole="dialogue"' : ''
    const marker = clip.transition
      ? `<marker start="${start}" value="${xmlAttribute(clip.transition.kind)}" note="${clip.transition.duration}s"/>`
      : ''
    return `<asset-clip ref="${ref}" name="${xmlAttribute(clip.source.label)}" offset="${offset}" start="${start}" duration="${duration}"${laneAttribute} enabled="${Number(enabled)}"${source}${role}>${retime}${adjust}${children}${marker}</asset-clip>`
  }

  const items = spine.map(({ start, end, media, connections: attached }) => {
    const children = attached
      .map((item) => {
        const delta = item.start - start
        return storyItem(item, media ? clipStart(media, delta) : time(delta), item.lane)
      })
      .join('')
    if (media) return storyItem(media, time(start), 0, children)
    return `<gap offset="${time(start)}" start="0s" duration="${time(end - start)}">${children}</gap>`
  })
  let resources = [...assets.values()].map((asset) => asset.xml).join('')
  if (titleCount)
    resources +=
      '<effect id="titleEffect" name="Basic Title" uid=".../Titles.localized/Bumper:Opener.localized/Basic Title.localized/Basic Title.moti"/>'
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9"><resources><format id="r1" frameDuration="1/${rate}s" width="${width}" height="${height}"/>${resources}</resources><project name="${xmlAttribute(name)}"><sequence format="r1" duration="${time(total)}" tcStart="0s" tcFormat="NDF"><spine>${items.join('')}</spine></sequence></project></fcpxml>`
}
