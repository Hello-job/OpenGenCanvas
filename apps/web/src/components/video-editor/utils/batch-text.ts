import type { TitleStyle } from './text-preset-styles'
import type { TextClip, VideoEditDocument } from '../types'

export function selectedText(clips: VideoEditDocument['clips'], ids: string[]) {
  if (ids.length < 2) return
  const selected = clips.filter(
    (clip): clip is TextClip => clip.kind === 'text' && ids.includes(clip.id),
  )
  if (
    selected.length !== ids.length ||
    selected.some((item) => item.textType !== selected[0].textType)
  )
    return
  return selected
}

function values(clip: TextClip) {
  const fontWeight = clip.fontWeight ?? (clip.bold === false ? 400 : 600)
  const fields: Record<string, unknown> = {
    ...clip,
    presetId: clip.presetId ?? 'default',
    fontFamily: clip.fontFamily ?? 'sans-serif',
    fontWeight,
    bold: fontWeight >= 600,
    letterSpacing: clip.letterSpacing ?? 0,
    lineHeight: clip.lineHeight ?? 125,
    textScale: clip.textScale ?? 100,
    maxWidth: clip.maxWidth ?? 95,
    textOpacity: clip.textOpacity ?? 100,
    strokeWidth: clip.strokeWidth ?? (clip.textType === 'subtitle' ? clip.fontSize / 12 : 0),
    strokeColor: clip.strokeColor ?? '#000000',
    strokeOpacity: clip.strokeOpacity ?? 100,
    backgroundColor: clip.backgroundColor ?? '#000000',
    backgroundOpacity: clip.backgroundOpacity ?? 0,
    backgroundBlur: clip.backgroundBlur ?? 0,
    backgroundRadius: clip.backgroundRadius ?? 0,
    wordHighlight: clip.wordHighlight ?? false,
    highlightColor: clip.highlightColor ?? '#ffffff',
    highlightBackground: clip.highlightBackground ?? '#000000',
    highlightOpacity: clip.highlightOpacity ?? 100,
    highlightBackgroundOpacity: clip.highlightBackgroundOpacity ?? 100,
    align: clip.align ?? 'center',
    italic: clip.italic ?? false,
  }
  for (const phase of ['enter', 'exit', 'loop'] as const) {
    fields[phase] = clip.animation?.[phase]?.kind
    fields['motion_' + phase + 'Duration'] = clip.animation?.[phase]?.duration
  }
  return fields
}
export function mixedTextFields(selected: TextClip[]) {
  const first = values(selected[0])
  const mixed = new Set<string>()
  for (const clip of selected.slice(1)) {
    const other = values(clip)
    for (const key of Object.keys(first)) if (first[key] !== other[key]) mixed.add(key)
  }
  return mixed
}

export function updateSelectedText(
  doc: VideoEditDocument,
  selected: TextClip[],
  next: TextClip,
  field?: string,
  preset?: TitleStyle,
): VideoEditDocument {
  const first = selected[0]
  const changes = Object.fromEntries(
    Object.entries(next).filter(
      ([key, value]) =>
        key !== 'animation' &&
        key !== 'duration' &&
        (key === field || value !== first[key as keyof TextClip]),
    ),
  )
  const phases = (['enter', 'exit', 'loop'] as const).filter(
    (key) =>
      field === key ||
      field === 'motion_' + key + 'Duration' ||
      next.animation?.[key] !== first.animation?.[key],
  )
  return {
    ...doc,
    clips: doc.clips.map((clip) => {
      if (clip.kind !== 'text' || !selected.includes(clip)) return clip
      const updated = { ...clip, ...preset, ...changes }
      if (phases.length) {
        const animation = { ...clip.animation }
        for (const key of phases) {
          const value = next.animation?.[key],
            previous = clip.animation?.[key]
          if (!value) delete animation[key]
          else if (field === 'motion_' + key + 'Duration' && previous)
            Object.assign(animation, {
              [key]: { ...previous, duration: value.duration },
            })
          else
            Object.assign(animation, {
              [key]: {
                ...value,
                duration: previous?.duration ?? value.duration,
              },
            })
        }
        updated.animation = Object.keys(animation).length ? animation : undefined
      }
      return updated
    }),
  }
}
