import { Vector3 } from 'three'
import type { StudioActorTrack, StudioShot, StudioVector } from '@/types/studio'

/** Pure time sampling: scrubbing backwards, capture and playback yield the same pose. */
export function sampleActorTrack(track: StudioActorTrack, time: number) {
  const first = track.keys[0],
    last = track.keys.at(-1)!
  const index = track.keys.findIndex((key) => key.time > time)
  const a = time < first.time ? first : index < 0 ? last : track.keys[index - 1]
  const b = time < first.time || index < 0 ? a : track.keys[index]
  const t = a === b ? 0 : Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time)))
  const position = new Vector3(...a.position).lerp(new Vector3(...b.position), t)
  const delta = Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw))
  let yaw = a.yaw + delta * t
  if (track.faceMovement) {
    // Look a short, symmetric interval along the route to round turns without
    // accumulating camera/actor lag. Stops hold the incoming heading.
    const point = (at: number) => {
      const i = track.keys.findIndex((key) => key.time > at)
      if (i <= 0) return new Vector3(...(i === 0 ? first : last).position)
      const left = track.keys[i - 1],
        right = track.keys[i]
      return new Vector3(...left.position).lerp(
        new Vector3(...right.position),
        (at - left.time) / (right.time - left.time),
      )
    }
    let direction = point(time + 0.15).sub(point(time - 0.15))
    if (direction.x ** 2 + direction.z ** 2 < 1e-8) {
      const end = index < 0 ? track.keys.length - 1 : Math.max(0, index - 1)
      for (let i = end; i > 0; i--) {
        direction = new Vector3(...track.keys[i].position).sub(
          new Vector3(...track.keys[i - 1].position),
        )
        if (direction.x ** 2 + direction.z ** 2 >= 1e-8) break
      }
    }
    if (direction.x ** 2 + direction.z ** 2 >= 1e-8) yaw = Math.atan2(direction.x, direction.z)
  }
  return { position: position.toArray() as StudioVector, yaw }
}

/** Insert a cut, trimming covered ranges and retaining both uncovered tails. */
export function insertStudioShot(shots: StudioShot[], shot: StudioShot): StudioShot[] {
  const next: StudioShot[] = []
  for (const old of shots) {
    if (old.id === shot.id) continue
    if (old.end <= shot.start || old.start >= shot.end) next.push(old)
    else {
      if (shot.start - old.start >= 0.01) next.push({ ...old, end: shot.start })
      if (old.end - shot.end >= 0.01)
        next.push({
          ...old,
          id: old.start < shot.start ? crypto.randomUUID() : old.id,
          start: shot.end,
        })
    }
  }
  return [...next, shot].sort((a, b) => a.start - b.start)
}

export function splitStudioShot(shots: StudioShot[], time: number): StudioShot[] {
  return shots.flatMap((shot) =>
    time - shot.start >= 0.01 && shot.end - time >= 0.01
      ? [
          { ...shot, end: time },
          { ...shot, id: crypto.randomUUID(), start: time },
        ]
      : [shot],
  )
}

export function studioShotAt(shots: StudioShot[], time: number, duration: number) {
  return shots.find(
    (shot) =>
      time >= shot.start && (time < shot.end || (time === duration && shot.end === duration)),
  )
}
