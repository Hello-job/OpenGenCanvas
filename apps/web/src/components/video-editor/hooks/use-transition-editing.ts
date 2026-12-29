import { useEffect, useMemo, useState } from 'react'
import { clipHidden } from '../utils/timeline'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import {
  changeTransitions,
  resolveTransitions,
  transitionSeams,
  type TransitionSeam,
} from '../utils/transition-seams'
import type { ClipTransition, VideoEditDocument } from '../types'
import type { useVideoEditor } from './use-video-editor'
import { useI18n } from '../video-editor-context'

type Kind = ClipTransition['kind']
export const transitionDragType = 'application/x-opengencanvas-clip-transition'
export const moveTransitionDragType = 'application/x-opengencanvas-move-transition'

export function useTransitionEditing(
  session: ReturnType<typeof useVideoEditor>,
  showProperties: () => void,
) {
  const { t } = useI18n()
  const toast = useNotifications()
  const { doc, time } = session
  const [ids, setIds] = useState<string[]>([])
  const [draft, setDraft] = useState<{
    base: VideoEditDocument
    doc: VideoEditDocument
    audition?: { id: string; end: number }
  }>()
  useEffect(() => {
    setDraft((previous) =>
      previous?.base === doc && (!previous.audition || session.playing) ? previous : undefined,
    )
  }, [doc, session.playing])
  const current = draft?.base === doc && (!draft.audition || session.playing) ? draft : undefined
  const display = current?.doc ?? doc
  const seams = useMemo(() => transitionSeams(doc.clips), [doc.clips])
  const visible = useMemo(() => transitionSeams(display.clips), [display.clips])
  useEffect(() => {
    if (session.selectedIds.length && ids.length) setIds([])
  }, [session.selectedIds.length, ids.length])
  const selected = session.selectedIds.length
    ? []
    : visible.filter((s) => s.right.transition && ids.includes(s.right.id))
  const active = selected.length === 1 ? selected[0] : undefined
  const disabled = session.readOnly || Boolean(session.busy)
  const cancel = () => {
    if (current?.audition) session.stop()
    setDraft(undefined)
  }
  const clear = () => {
    setIds([])
    cancel()
  }
  const focus = (seam: TransitionSeam, multiple = false) => {
    cancel()
    session.stop()
    session.setSelected(null)
    const id = seam.right.id
    setIds(multiple ? ids.filter((x) => x !== id).concat(ids.includes(id) ? [] : [id]) : [id])
    if (!multiple) session.setTime(seam.time - (seam.right.transition?.duration ?? 0) / 2)
    showProperties()
  }
  const change = (targets: TransitionSeam[], value?: ClipTransition, preview = false) => {
    if (disabled) return
    const next = {
      ...doc,
      clips: changeTransitions(doc.clips, targets, value),
    }
    if (preview) {
      session.stop()
      setDraft({ base: doc, doc: next })
      return
    }
    cancel()
    session.commit(next)
    if (!value) setIds([])
  }
  const apply = (kind: Kind, preview: boolean, target?: TransitionSeam) => {
    if (disabled) return
    let seam =
      target ?? seams.find((item) => item.right.id === (current?.audition?.id ?? active?.right.id))
    if (!seam) {
      for (const candidate of seams) {
        if (candidate.right.transition || clipHidden(doc, candidate.right)) continue
        if (!seam || Math.abs(candidate.time - time) < Math.abs(seam.time - time)) seam = candidate
      }
    }
    if (!seam) {
      toast.info(t('videoEditor.noFreeTransition'))
      return
    }
    const previous = seam.right.transition
    const value = {
      from: seam.left.id,
      kind,
      duration: previous?.requestedDuration ?? previous?.duration ?? 2,
    }
    const next = { ...doc, clips: changeTransitions(doc.clips, [seam], value) }
    const cut = transitionSeams(next.clips).find((item) => item.right.id === seam.right.id)!
    if (preview) {
      const half = cut.right.transition!.duration / 2
      setDraft({
        base: doc,
        doc: next,
        audition: { id: cut.right.id, end: cut.time + half },
      })
      session.setTime(cut.time - half)
      session.setPlaying(true)
      return
    }
    if (previous?.kind !== kind) session.commit(next)
    focus(cut)
  }
  const resize = (seam: TransitionSeam, duration: number, preview = false) => {
    const original = seams.find((s) => s.right.id === seam.right.id)?.right.transition
    if (duration === (original?.requestedDuration ?? original?.duration)) {
      cancel()
      return
    }
    const tr = seam.right.transition
    if (tr) change([seam], { from: tr.from, kind: tr.kind, duration }, preview)
  }
  const applyAll = (seam: TransitionSeam) => {
    const tr = seam.right.transition
    if (tr)
      change(
        seams.filter((s) => !clipHidden(doc, s.right)),
        { ...tr, duration: tr.requestedDuration ?? tr.duration },
      )
  }
  const remove = (seam?: TransitionSeam) => change(seam ? [seam] : selected)
  const move = (sourceId: string, targetId: string) => {
    if (disabled || sourceId === targetId) return
    const source = seams.find((item) => item.right.id === sourceId)
    const target = seams.find((item) => item.right.id === targetId)
    const transition = source?.right.transition
    if (!transition || !target || target.right.transition || clipHidden(doc, target.right)) return
    const clips = resolveTransitions(
      doc.clips.map((clip) => {
        if (clip.kind !== 'video') return clip
        if (clip.id === sourceId) {
          const next = { ...clip }
          delete next.transition
          return next
        }
        if (clip.id === targetId)
          return {
            ...clip,
            transition: { ...transition, from: target.left.id },
          }
        return clip
      }),
    )
    const next = transitionSeams(clips).find((seam) => seam.right.id === targetId)
    if (!next?.right.transition) return
    session.commit({ ...doc, clips })
    focus(next)
    return true
  }
  return {
    display,
    playbackEnd: current?.audition?.end,
    seams,
    visible,
    selected,
    active,
    disabled,
    focus,
    apply,
    resize,
    applyAll,
    move,
    remove,
    clear,
    cancel,
  }
}
export type TransitionEditing = ReturnType<typeof useTransitionEditing>
