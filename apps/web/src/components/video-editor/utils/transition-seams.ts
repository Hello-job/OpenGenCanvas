import { clipDuration, trackId, maxTransitionDuration, MIN_CLIP_DURATION } from './clip-timing'
import type { EditClip, MediaClip, VideoEditorTranslate, ClipTransition } from '../types'

export type TransitionSeam = {
  left: MediaClip
  right: MediaClip
  time: number
  index: number
}

export function videoTracks(clips: readonly EditClip[]): MediaClip[][] {
  const tracks = new Map<string | undefined, MediaClip[]>([[undefined, []]])
  for (const clip of clips) {
    if (clip.kind !== 'video') continue
    const id = clip.overlay ? trackId(clip) : undefined
    const row = tracks.get(id)
    if (row) row.push(clip)
    else tracks.set(id, [clip])
  }
  return [...tracks.values()]
    .filter((row) => row.length)
    .map((row) => row.sort((a, b) => a.start - b.start))
}

export function transitionSeams(clips: readonly EditClip[]): TransitionSeam[] {
  const seams: TransitionSeam[] = []
  for (const row of videoTracks(clips)) {
    for (let index = 1; index < row.length; index++) {
      const left = row[index - 1],
        right = row[index]
      if (Math.abs(left.start + clipDuration(left) - right.start) <= 1e-6)
        seams.push({ left, right, time: right.start, index })
    }
  }
  return seams
}

export function resolveTransitions(clips: EditClip[]): EditClip[] {
  if (!clips.some((clip) => clip.kind !== 'text' && clip.transition)) return clips
  // 先记录各切点的请求值，再按同一镜头两侧共用的时长等比缩短，避免依赖遍历顺序。
  const incoming = new Map<string, { left: MediaClip; requested: number }>()
  const outgoing = new Map<string, number>()
  for (const { left, right } of transitionSeams(clips)) {
    const tr = right.transition
    if (!tr || tr.from !== left.id) continue
    const requested = Math.min(
      tr.requestedDuration ?? tr.duration,
      maxTransitionDuration(left, right),
    )
    if (!(requested > 0)) continue
    incoming.set(right.id, { left, requested })
    outgoing.set(left.id, requested)
  }
  let changed = false
  const resolved = clips.map((clip) => {
    if (clip.kind === 'text' || !clip.transition) return clip
    const request = incoming.get(clip.id)
    if (!request) {
      changed = true
      const next = { ...clip }
      delete next.transition
      return next
    }
    const { left, requested } = request
    const duration =
      requested *
      Math.min(
        1,
        (2 * clipDuration(left)) / ((incoming.get(left.id)?.requested ?? 0) + requested),
        (2 * clipDuration(clip)) / (requested + (outgoing.get(clip.id) ?? 0)),
      )
    const tr = clip.transition
    const original = tr.requestedDuration ?? tr.duration
    const requestedDuration = duration < original ? original : undefined
    if (duration === tr.duration && requestedDuration === tr.requestedDuration) return clip
    changed = true
    return {
      ...clip,
      transition: {
        from: tr.from,
        kind: tr.kind,
        duration,
        ...(requestedDuration && { requestedDuration }),
      },
    }
  })
  // 外部文档与已提交版本共享引用时，控制器才能保持撤销栈和正在进行的导出。
  return changed ? resolved : clips
}

export function changeTransitions(
  clips: readonly EditClip[],
  targets: readonly TransitionSeam[],
  value?: ClipTransition,
) {
  const byRight = new Map(targets.map((seam) => [seam.right.id, seam]))
  return resolveTransitions(
    clips.map((clip) => {
      if (clip.kind !== 'video') return clip
      const seam = byRight.get(clip.id)
      if (!seam) return clip
      if (!value) {
        const next = { ...clip }
        delete next.transition
        return next
      }
      const transition = {
        from: seam.left.id,
        kind: value.kind,
        duration: Math.min(
          Math.max(MIN_CLIP_DURATION, value.duration),
          maxTransitionDuration(seam.left, clip),
        ),
      }
      return { ...clip, transition }
    }),
  )
}

export function transitionSeamLabel(seam: TransitionSeam, t: VideoEditorTranslate) {
  return t('videoEditor.transitionBetween', {
    left: seam.left.source.label,
    right: seam.right.source.label,
  })
}
