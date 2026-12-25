import { measureTrackGaps } from '../components/timeline/timeline-track-drop'
import {
  placeTracks,
  timelineRows,
  reorderTrack as reorderTimelineTrack,
} from '../utils/timeline-tracks'
import { useEffect, useMemo, useState, type DragEvent, type KeyboardEvent } from 'react'
import { builtinGrades } from '../utils/builtin-grades'
import { NEUTRAL_CLIP_COLOR } from '../utils/clip-appearance'
import { previewDuration, MIN_CLIP_DURATION } from '../utils/timeline'
import type { ClipColorAdjustment, ColorClip, VideoEditDocument } from '../types'
import type { useVideoEditor } from './use-video-editor'
import { useI18n } from '../video-editor-context'

export const colorDragType = 'application/x-opengencanvas-color-preset'
export function useColorTrack(session: ReturnType<typeof useVideoEditor>, show: () => void) {
  const { t } = useI18n()
  const { doc, time } = session
  const duration = previewDuration(doc)
  const clips = doc.colorClips ?? []
  const trackIds = useMemo(
    () =>
      timelineRows(doc)
        .filter((row) => row.id !== 'video' && row.kind !== 'audio')
        .map((row) => row.id)
        .reverse(),
    [doc],
  )
  const disabled = session.readOnly || !!session.busy || !duration
  const [id, setId] = useState<string>()
  const [draft, setDraft] = useState<{
    base: VideoEditDocument
    clip: ColorClip
  }>()
  useEffect(() => {
    if (id && session.selectedIds.length) {
      setId(undefined)
      setDraft(undefined)
    }
  }, [id, session.selectedIds.length])
  const selected = session.selectedIds.length ? undefined : clips.find((c) => c.id === id)
  const current = draft?.base === doc ? draft.clip : undefined
  const replace = (clip: ColorClip) =>
    clips.some((c) => c.id === clip.id)
      ? clips.map((c) => (c.id === clip.id ? clip : c))
      : [...clips, clip]
  const cancel = () => setDraft(undefined)
  const clear = () => {
    cancel()
    setId(undefined)
  }
  const focus = (clip: ColorClip) => {
    cancel()
    session.stop()
    session.setSelected(null)
    setId(clip.id)
    if (time < clip.start || time >= clip.start + clip.duration) session.setTime(clip.start)
    show()
  }
  const update = (clip: ColorClip, preview = false) => {
    if (disabled) return
    if (preview) {
      setDraft({ base: doc, clip })
      return
    }
    cancel()
    session.commit({ ...doc, colorClips: replace(clip) })
  }
  const reorderTrack = (trackId: string, destination: string) => {
    if (disabled || trackId === destination) return
    cancel()
    session.commit(reorderTimelineTrack(doc, trackId, destination))
  }
  const move = (clip: ColorClip, before?: string) => {
    if (disabled) return
    cancel()
    const split = before && clips.some((c) => c.id !== clip.id && c.trackId === clip.trackId)
    const next = split ? { ...clip, trackId: crypto.randomUUID() } : clip
    const settings = doc.tracks?.[clip.trackId]
    const changed = {
      ...doc,
      colorClips: replace(next),
      ...(before && { trackOrder: timelineRows(doc).map((r) => r.id) }),
      ...(split && settings && { tracks: { ...doc.tracks, [next.trackId]: settings } }),
    }
    session.commit(before ? placeTracks(changed, [next.trackId], before) : changed)
  }
  const blank = { ...NEUTRAL_CLIP_COLOR, formulaVersion: 1 as const }
  const add = (
    name: string,
    colorAdjustment: ClipColorAdjustment,
    start = 0,
    trackId?: string,
    before?: string,
  ) => {
    if (disabled) return
    start = Math.max(0, Math.min(start, duration - MIN_CLIP_DURATION))
    const id = crypto.randomUUID()
    const row = clips.filter((c) => c.trackId === trackId)
    const overlap = row.some((c) => c.start <= start && start < c.start + c.duration)
    const end = overlap
      ? duration
      : Math.min(duration, ...row.filter((c) => c.start > start).map((c) => c.start))
    const clip = {
      id,
      trackId: overlap ? id : (trackId ?? id),
      name,
      start,
      duration: end - start,
      colorAdjustment,
    }
    if (before && clip.trackId === id)
      session.commit(placeTracks({ ...doc, colorClips: [...clips, clip] }, [id], before))
    else update(clip)
    focus(clip)
  }
  const remove = (clip: ColorClip) => {
    if (disabled) return
    clear()
    session.commit({
      ...doc,
      colorClips: clips.filter((c) => c.id !== clip.id),
    })
  }
  const canSplit = (clip: ColorClip, at = time) =>
    at - clip.start >= MIN_CLIP_DURATION && clip.start + clip.duration - at >= MIN_CLIP_DURATION
  const split = (clip: ColorClip) => {
    const at = session.getPlaybackTime()
    if (disabled || !canSplit(clip, at)) return
    const right = {
      ...clip,
      id: crypto.randomUUID(),
      start: at,
      duration: clip.start + clip.duration - at,
    }
    session.commit({
      ...doc,
      colorClips: clips.flatMap((c) =>
        c.id === clip.id ? [{ ...clip, duration: at - clip.start }, right] : [c],
      ),
    })
    focus(right)
  }
  const duplicate = (clip: ColorClip) => {
    if (disabled) return
    const id = crypto.randomUUID()
    const copy = { ...clip, id, trackId: id }
    update(copy)
    focus(copy)
  }
  const copy = (clip: ColorClip, cut = false) => {
    session.copyColor(clip.id)
    if (cut) remove(clip)
  }
  const keyDown = (e: KeyboardEvent) => {
    if (!selected) return false
    const cmd = e.ctrlKey || e.metaKey
    if (e.key === 'Escape') clear()
    else if (e.key === 'Backspace' || e.key === 'Delete') remove(selected)
    else if (cmd && ['c', 'x'].includes(e.key.toLowerCase()))
      copy(selected, e.key.toLowerCase() === 'x')
    else if (cmd && e.key.toLowerCase() === 'd') duplicate(selected)
    else if ((cmd && e.key.toLowerCase() === 'b') || (!cmd && e.key.toLowerCase() === 's'))
      split(selected)
    else return false
    e.preventDefault()
    e.stopPropagation()
    return true
  }
  const drop = (e: DragEvent, zoom: number) => {
    if (disabled || !e.dataTransfer.types.includes(colorDragType)) return
    const element = e.target as Element
    const timeline = element.closest<HTMLElement>('[data-edit-timeline]')
    if (!timeline) return
    e.preventDefault()
    e.stopPropagation()
    e.dataTransfer.dropEffect = 'copy'
    if (e.type !== 'drop') return
    const key = e.dataTransfer.getData(colorDragType)
    const preset =
      key === 'blank'
        ? { name: t('videoEditor.blankGrade'), color: blank }
        : (builtinGrades.find((item) => item.id === key) ??
          (key && doc.colorPresets?.[Number(key)]))
    if (!preset) return
    const { rows, middle, before } = measureTrackGaps(timeline, false)(e.clientY)
    const x = e.clientX - rows[0].bounds.left
    add(
      preset.name,
      preset.color,
      x / zoom,
      middle?.kind === 'color' ? middle.id : undefined,
      before,
    )
  }
  return {
    selected,
    trackIds,
    reorderTrack,
    move,
    disabled,
    focus,
    clear,
    cancel,
    update,
    add,
    remove,
    split,
    canSplit,
    duplicate,
    copy,
    paste: session.canPaste ? () => session.pasteClip() : undefined,
    keyDown,
    drop,
    display: current ? replace(current) : doc.colorClips,
    preview: (colorAdjustment?: ClipColorAdjustment, newLayer = false) => {
      if (!colorAdjustment) {
        cancel()
        return
      }
      session.stop()
      const target = newLayer ? undefined : selected
      if (target && (time < target.start || time >= target.start + target.duration))
        session.setTime(target.start)
      update(
        {
          ...(target ?? {
            id: 'preview',
            trackId: 'preview',
            start: 0,
            duration,
          }),
          colorAdjustment,
        },
        true,
      )
    },
    change: (colorAdjustment?: ClipColorAdjustment) => {
      if (selected) update({ ...selected, colorAdjustment: colorAdjustment ?? blank })
      else if (colorAdjustment) add(t('videoEditor.gradeLayer'), colorAdjustment)
    },
  }
}
export type ColorEditing = ReturnType<typeof useColorTrack>
