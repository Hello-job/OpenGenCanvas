import type {
  DirectorCameraPath,
  DirectorCameraTimelineClip,
  DirectorDeskProject,
} from '@/types/director'

export const DIRECTOR_MIN_CLIP_DURATION = 0.2
export const DIRECTOR_CAPTURE_FPS = 30

export function getDirectorCameraClips(project: DirectorDeskProject) {
  return (project.cameraTimeline?.tracks ?? [])
    .flatMap((track) => track.clips)
    .sort((a, b) => a.start - b.start)
}

export function getDirectorTrackEnd(project: DirectorDeskProject) {
  const cameraEnd = getDirectorCameraClips(project).reduce(
    (end, clip) => Math.max(end, clip.start + clip.duration),
    0,
  )
  const characterEnd = project.objects.reduce((previousEnd, object) => {
    const end = Object.values(object.animation ?? {}).reduce(
      (last, keys) => Math.max(last, keys.at(-1)?.time ?? 0),
      previousEnd,
    )
    if ((object.motionPath?.keyframes.length ?? 0) < 2) return end
    const start = Math.max(0, object.motionPath?.start ?? 0)
    const duration = Math.max(
      DIRECTOR_MIN_CLIP_DURATION,
      object.motionPath?.duration ?? project.timelineDuration ?? 6,
    )
    return Math.max(end, start + duration)
  }, 0)
  return Math.max(cameraEnd, characterEnd)
}

export function getDirectorTimelineDuration(project: DirectorDeskProject) {
  return Math.max(project.timelineDuration ?? 0, getDirectorTrackEnd(project))
}

export function findDirectorCameraTimelineFrame(
  project: DirectorDeskProject,
  time: number,
): {
  clip: DirectorCameraTimelineClip
  path: DirectorCameraPath
  progress: number
} | null {
  const clips = getDirectorCameraClips(project)
  const active = clips.find((clip) => time >= clip.start && time <= clip.start + clip.duration)
  const clip =
    active ??
    [...clips].reverse().find((candidate) => candidate.start + candidate.duration < time) ??
    clips.find((candidate) => candidate.start > time)
  if (!clip) return null
  const path = project.cameraPaths?.find((candidate) => candidate.id === clip.pathId)
  if (!path) return null
  let progress: number
  if (time < clip.start) {
    progress = 0
  } else if (time > clip.start + clip.duration) {
    progress = 1
  } else {
    progress = (time - clip.start) / Math.max(DIRECTOR_MIN_CLIP_DURATION, clip.duration)
  }
  return { clip, path, progress: Math.min(1, Math.max(0, progress)) }
}

export function snapDirectorTimelineTime(
  value: number,
  project: DirectorDeskProject,
  excludedClipId?: string,
  threshold = 0.12,
) {
  const candidates = getDirectorCameraClips(project)
    .filter((clip) => clip.id !== excludedClipId)
    .flatMap((clip) => [clip.start, clip.start + clip.duration])
  project.objects.forEach((object) => {
    if (object.id === excludedClipId || (object.motionPath?.keyframes.length ?? 0) < 2) {
      return
    }
    const start = Math.max(0, object.motionPath?.start ?? 0)
    const duration = Math.max(
      DIRECTOR_MIN_CLIP_DURATION,
      object.motionPath?.duration ?? project.timelineDuration ?? 6,
    )
    candidates.push(start, start + duration)
  })
  candidates.push(Math.round(value))
  const closest = candidates.reduce<number | null>((best, candidate) => {
    if (Math.abs(candidate - value) > threshold) return best
    return best === null || Math.abs(candidate - value) < Math.abs(best - value) ? candidate : best
  }, null)
  return Math.max(0, closest ?? value)
}
