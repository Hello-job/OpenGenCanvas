import type {
  EditSource,
  MediaClip,
  VideoEditDocument,
  VideoEditorSource,
} from '@/components/video-editor/types'
import { isMainClip, previewDuration } from '@/components/video-editor/utils/timeline'
import type { CanvasDocument, CanvasNode } from '../document'
import type { MediaAsset } from '@/types/media'

type Timeline = NonNullable<CanvasNode['data']['authoring']>['timeline']

function timelineSource(asset: MediaAsset, label: string): VideoEditorSource {
  const kind = asset.contentType.startsWith('image/')
    ? 'image'
    : asset.contentType === 'video/mp4'
      ? 'video'
      : 'audio'
  return { id: asset.id, kind, url: asset.url, label }
}

// The order of incoming edges determines shot order. Other canvas media stay in the library.
export function canvasTimeline(doc: CanvasDocument, id: string) {
  return timelineFromInputs(
    doc.nodes.find((n) => n.id === id),
    timelineInputs(doc, id),
    doc.nodes,
  )
}

export function timelineInputs(doc: CanvasDocument, id: string) {
  const nodes = new Map(doc.nodes.map((n) => [n.id, n]))
  return doc.edges
    .filter((e) => e.target === id && !e.derived)
    .sort((a, b) => a.order - b.order)
    .flatMap((e) => nodes.get(e.source) ?? [])
}

export function timelineFromInputs(
  current: CanvasNode | undefined,
  linked: CanvasNode[],
  candidates: CanvasNode[] = [],
) {
  const sources = new Map<string, EditSource>()
  for (const node of [...linked, ...(current ? [current] : []), ...candidates]) {
    const asset = node.data.result
    if (!asset || sources.has(asset.id) || asset.contentType === 'image/svg+xml') continue
    sources.set(asset.id, {
      ...timelineSource(asset, node.name),
      width: asset.width,
      height: asset.height,
      duration: 'durationMs' in asset && asset.durationMs ? asset.durationMs / 1000 : 0,
    })
  }
  const connected = new Set(linked.map((n) => n.data.result?.id).filter((id) => id !== undefined))
  const timeline = current?.data.authoring?.timeline
  const { project, missing } = readTimeline(timeline, sources)
  return {
    sources: [...sources.values()],
    connected,
    own: current?.data.result?.id,
    project,
    missing,
  }
}

function readTimeline(entries: Timeline, sources: Map<string, EditSource>) {
  const project: VideoEditDocument = { version: 1, clips: [] }
  let cursor = 0,
    missing = false
  for (const entry of entries ?? []) {
    const source = sources.get(entry.assetId)
    const voice = entry.audioId && sources.get(entry.audioId)
    if (
      !source ||
      source.kind === 'audio' ||
      (entry.audioId && (!voice || voice.kind !== 'audio'))
    ) {
      missing = true
      continue
    }
    const clip: MediaClip = {
      id: crypto.randomUUID(),
      kind: 'video',
      source: { ...source, duration: Math.max(source.duration, entry.end) },
      start: cursor,
      in: entry.start,
      out: entry.end,
      muted: entry.mute || Boolean(voice),
      speed: 1,
      volume: 1,
      fadeIn: 0,
      fadeOut: 0,
    }
    project.clips.push(clip)
    const length = entry.end - entry.start
    if (voice)
      project.clips.push({
        ...clip,
        id: crypto.randomUUID(),
        kind: 'audio',
        source: { ...voice, duration: voice.duration || length },
        in: 0,
        out: Math.min(length, voice.duration || length),
        muted: entry.mute,
      })
    cursor += length
  }
  return { project, missing }
}

// Only send edits that the existing canvas timeline can represent without losing information.
export function simpleTimeline(doc: VideoEditDocument, assets: ReadonlySet<string>): Timeline {
  if (
    !doc.clips.length ||
    doc.clips.length > 60 ||
    previewDuration(doc) > 600 ||
    doc.aspectRatio ||
    doc.resolution ||
    doc.frameRate ||
    doc.freeMain ||
    doc.targetDuration ||
    doc.colorClips?.length ||
    doc.colorPresets?.length ||
    Object.keys(doc.tracks ?? {}).length
  )
    return
  const entries: NonNullable<Timeline> = []
  const voices = new Map<number, MediaClip>()
  const main: MediaClip[] = []
  for (const clip of doc.clips) {
    if (
      clip.kind === 'text' ||
      !assets.has(clip.source.id) ||
      clip.speed !== 1 ||
      clip.transition ||
      clip.colorAdjustment ||
      clip.transform ||
      (clip.opacity ?? 1) !== 1 ||
      clip.volume !== 1 ||
      clip.fadeIn ||
      clip.fadeOut ||
      clip.gapBefore ||
      clip.in < 0 ||
      clip.out > 86400 ||
      clip.out - clip.in < 0.039999
    )
      return
    if (isMainClip(clip)) main.push(clip)
    else if (clip.kind === 'audio' && clip.source.kind === 'audio' && !voices.has(clip.start))
      voices.set(clip.start, clip)
    else return
  }
  if (!main.length || main.length > 30) return
  let cursor = 0
  for (const clip of main) {
    if (Math.abs(cursor - clip.start) > 1e-6) return
    const length = clip.out - clip.in
    const voice = voices.get(clip.start)
    // The legacy audioId always replaces the original sound, from audio time zero.
    if (voice) {
      if (
        !clip.muted ||
        voice.in !== 0 ||
        Math.abs(voice.out - Math.min(length, voice.source.duration)) > 1e-6
      )
        return
      voices.delete(clip.start)
    }
    entries.push({
      assetId: clip.source.id,
      start: clip.in,
      end: clip.out,
      mute: voice?.muted ?? clip.muted,
      ...(voice ? { audioId: voice.source.id } : {}),
    })
    cursor += length
  }
  return voices.size ? undefined : entries
}
