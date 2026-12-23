import type { DirectorCharacterMotionPath, DirectorSceneObject } from '@/types/director'

export const DIRECTOR_MIN_CHARACTER_CLIP_DURATION = 0.2

export type DirectorCharacterMotionRange = {
  start: number
  duration: number
  end: number
}

export function getDirectorCharacterMotionRange(
  path: DirectorCharacterMotionPath,
  fallbackDuration: number,
): DirectorCharacterMotionRange {
  const start = Math.max(0, path.start ?? 0)
  const duration = Math.max(DIRECTOR_MIN_CHARACTER_CLIP_DURATION, path.duration ?? fallbackDuration)
  return { start, duration, end: start + duration }
}

export function getDirectorCharacterMotionProgress(
  path: DirectorCharacterMotionPath,
  timelineTime: number,
  fallbackDuration: number,
) {
  const range = getDirectorCharacterMotionRange(path, fallbackDuration)
  return Math.min(1, Math.max(0, (timelineTime - range.start) / range.duration))
}

export function getDirectorCharacterTimelineObjects(objects: DirectorSceneObject[]) {
  return objects.filter(
    (object) => object.kind === 'character' && (object.motionPath?.keyframes.length ?? 0) > 0,
  )
}
