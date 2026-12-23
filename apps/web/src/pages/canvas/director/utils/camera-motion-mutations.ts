import type {
  DirectorCameraPath,
  DirectorCameraPathPoint,
  DirectorCameraTimelineClip,
  DirectorDeskProject,
} from '@/types/director'
import { DIRECTOR_MIN_CLIP_DURATION } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { getDirectorCameraLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'
import { translateDirectorPathPositions } from '@/pages/canvas/director/utils/path-center'

export function appendDirectorCameraPath(
  project: DirectorDeskProject,
  path: DirectorCameraPath,
  createId: () => string,
) {
  const normalizedPath = {
    ...path,
    lookAtPosition: getDirectorCameraLookAtPosition(path),
  }
  const tracks = project.cameraTimeline?.tracks ?? []
  const cameraTrack = tracks.find((track) => track.kind === 'camera')
  const start =
    cameraTrack?.clips.reduce((end, clip) => Math.max(end, clip.start + clip.duration), 0) ?? 0
  const clip: DirectorCameraTimelineClip = {
    id: createId(),
    pathId: normalizedPath.id,
    name: normalizedPath.name,
    start,
    duration: 5,
  }
  const nextTrack = cameraTrack
    ? { ...cameraTrack, clips: [...cameraTrack.clips, clip] }
    : {
        id: createId(),
        name: '镜头轨道 1',
        kind: 'camera' as const,
        clips: [clip],
      }
  return {
    project: {
      ...project,
      cameraPaths: [...(project.cameraPaths ?? []), normalizedPath],
      cameraTimeline: {
        tracks: cameraTrack
          ? tracks.map((track) => (track.id === cameraTrack.id ? nextTrack : track))
          : [...tracks, nextTrack],
      },
    },
    clipId: clip.id,
  }
}

export function updateDirectorCameraPathMutation(
  project: DirectorDeskProject,
  pathId: string,
  patch: Partial<DirectorCameraPath>,
) {
  return {
    ...project,
    cameraPaths: (project.cameraPaths ?? []).map((path) =>
      path.id === pathId ? { ...path, ...patch } : path,
    ),
  }
}

export function updateDirectorCameraPathPointMutation(
  project: DirectorDeskProject,
  pathId: string,
  pointId: string,
  patch: Partial<DirectorCameraPathPoint>,
) {
  return {
    ...project,
    cameraPaths: (project.cameraPaths ?? []).map((path) =>
      path.id === pathId
        ? {
            ...path,
            points: path.points.map((point) =>
              point.id === pointId ? { ...point, ...patch } : point,
            ),
          }
        : path,
    ),
  }
}

export function moveDirectorCameraPathMutation(
  project: DirectorDeskProject,
  pathId: string,
  center: DirectorCameraPathPoint['position'],
) {
  return {
    ...project,
    cameraPaths: (project.cameraPaths ?? []).map((path) => {
      if (path.id !== pathId) return path
      const positions = translateDirectorPathPositions(
        path.points.map((point) => point.position),
        center,
      )
      return {
        ...path,
        points: path.points.map((point, index) => ({
          ...point,
          position: positions[index] ?? point.position,
        })),
      }
    }),
  }
}

export function updateDirectorCameraTimelineClipMutation(
  project: DirectorDeskProject,
  clipId: string,
  patch: Partial<DirectorCameraTimelineClip>,
) {
  return {
    ...project,
    cameraTimeline: {
      tracks: (project.cameraTimeline?.tracks ?? []).map((track) => ({
        ...track,
        clips: track.clips.map((clip) =>
          clip.id === clipId
            ? {
                ...clip,
                ...patch,
                start: Math.max(0, patch.start ?? clip.start),
                duration: Math.max(DIRECTOR_MIN_CLIP_DURATION, patch.duration ?? clip.duration),
              }
            : clip,
        ),
      })),
    },
  }
}

export function removeDirectorCameraPathMutation(project: DirectorDeskProject, pathId: string) {
  return {
    ...project,
    cameraPaths: (project.cameraPaths ?? []).filter((path) => path.id !== pathId),
    cameraTimeline: {
      tracks: (project.cameraTimeline?.tracks ?? [])
        .map((track) => ({
          ...track,
          clips: track.clips.filter((clip) => clip.pathId !== pathId),
        }))
        .filter((track) => track.clips.length > 0),
    },
  }
}

export function removeDirectorCameraTimelineClipMutation(
  project: DirectorDeskProject,
  clipId: string,
) {
  const removedClip = (project.cameraTimeline?.tracks ?? [])
    .flatMap((track) => track.clips)
    .find((clip) => clip.id === clipId)
  const tracks = (project.cameraTimeline?.tracks ?? [])
    .map((track) => ({
      ...track,
      clips: track.clips.filter((clip) => clip.id !== clipId),
    }))
    .filter((track) => track.clips.length > 0)
  const referencedPathIds = new Set(
    tracks.flatMap((track) => track.clips.map((clip) => clip.pathId)),
  )

  return {
    ...project,
    cameraPaths: removedClip
      ? (project.cameraPaths ?? []).filter(
          (path) => path.id !== removedClip.pathId || referencedPathIds.has(path.id),
        )
      : (project.cameraPaths ?? []),
    cameraTimeline: {
      tracks,
    },
  }
}
