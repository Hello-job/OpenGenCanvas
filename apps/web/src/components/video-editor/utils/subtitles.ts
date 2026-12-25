import type { EditClip, SubtitleClip, TextClip, VideoEditDocument } from '../types'

export const MAX_SUBTITLES = 500
export function isSubtitle(clip: EditClip): clip is SubtitleClip {
  return clip.kind === 'text' && clip.textType === 'subtitle'
}

export function subtitleTrackId(clip: TextClip) {
  return clip.trackId ?? 'subtitles'
}

export function subtitleStyle(clip?: TextClip) {
  return {
    presetId: clip?.presetId,
    textOpacity: clip?.textOpacity,
    highlightOpacity: clip?.highlightOpacity,
    highlightBackgroundOpacity: clip?.highlightBackgroundOpacity,
    animation: clip?.animation,
    textScale: clip?.textScale,
    strokeOpacity: clip?.strokeOpacity,
    backgroundRadius: clip?.backgroundRadius,
    backgroundBlur: clip?.backgroundBlur,
    wordHighlight: clip?.wordHighlight,
    highlightColor: clip?.highlightColor,
    highlightBackground: clip?.highlightBackground,
    fontWeight: clip?.fontWeight,
    maxWidth: clip?.maxWidth,
    strokeWidth: clip?.strokeWidth,
    strokeColor: clip?.strokeColor,
    backgroundColor: clip?.backgroundColor,
    backgroundOpacity: clip?.backgroundOpacity,
    fontFamily: clip?.fontFamily,
    letterSpacing: clip?.letterSpacing,
    lineHeight: clip?.lineHeight,
    fontSize: clip?.fontSize ?? 48,
    color: clip?.color ?? '#ffffff',
    x: clip?.x ?? 0.5,
    y: clip?.y ?? 0.9,
    bold: clip?.bold ?? true,
    italic: clip?.italic ?? false,
    align: clip?.align ?? 'center',
  }
}

export function receivesTextStyle(item: EditClip, source: TextClip) {
  return (
    item.kind === 'text' &&
    item.id !== source.id &&
    item.textType === source.textType &&
    (isSubtitle(source) || (item.trackId ?? item.id) === (source.trackId ?? source.id))
  )
}

export function applyTextStyle(
  doc: VideoEditDocument,
  source: TextClip,
  sameTrackOnly = false,
): VideoEditDocument {
  const style = subtitleStyle(source)
  return {
    ...doc,
    clips: doc.clips.map((item) =>
      receivesTextStyle(item, source) &&
      (!sameTrackOnly || (isSubtitle(item) && subtitleTrackId(item) === subtitleTrackId(source)))
        ? { ...item, ...style }
        : item,
    ),
  }
}

export function createSubtitle(
  id: string,
  text: string,
  start: number,
  duration: number,
  template?: TextClip,
): SubtitleClip {
  return {
    id,
    kind: 'text',
    textType: 'subtitle',
    text,
    start,
    duration,
    ...(template?.textType === 'subtitle' && template.trackId ? { trackId: template.trackId } : {}),
    ...subtitleStyle(template),
    maxWidth: template ? template.maxWidth : 95,
  }
}

/** Style edits apply within a subtitle track; timing and text stay local to a cue. */
export function updateEditClip(doc: VideoEditDocument, next: EditClip): VideoEditDocument {
  const original = doc.clips.find((clip) => clip.id === next.id)
  if (!original) return doc
  let style: Partial<ReturnType<typeof subtitleStyle>> = {}
  if (isSubtitle(original) && isSubtitle(next)) {
    const before = subtitleStyle(original)
    const after = subtitleStyle(next)
    style = Object.fromEntries(
      Object.entries(after).filter(([key, value]) => before[key as keyof typeof before] !== value),
    )
  }
  return {
    ...doc,
    clips: doc.clips.map((clip) => {
      if (clip.id === next.id) return next
      if (
        isSubtitle(clip) &&
        isSubtitle(original) &&
        subtitleTrackId(clip) === subtitleTrackId(original) &&
        Object.keys(style).length
      )
        return { ...clip, ...style }
      return clip
    }),
  }
}

// 手填字幕没有音素时间戳，按当前句的起止时间等分词区间。
const segmenter = new Intl.Segmenter(undefined, { granularity: 'word' })
export function subtitleWords(clip: TextClip) {
  if (!clip.wordHighlight) return []
  return Array.from(segmenter.segment(clip.text)).filter((word) => word.isWordLike)
}
