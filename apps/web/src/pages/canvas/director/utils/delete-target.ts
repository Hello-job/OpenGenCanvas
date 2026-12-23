import type { DirectorDeskProject } from '@/types/director'

export type DirectorDeleteTarget =
  | { kind: 'character-path'; characterId: string }
  | { kind: 'object'; objectId: string }
  | { kind: 'route-point'; characterId: string; pointId: string }
  | { kind: 'timeline-clip'; clipId: string }

export function resolveDirectorDeleteTarget({
  project,
  selectedCharacterPathId,
  selectedObjectId,
  selectedRoutePointId,
  selectedTimelineClipId,
}: {
  project: DirectorDeskProject | null
  selectedCharacterPathId: string | null
  selectedObjectId: string | null
  selectedRoutePointId: string | null
  selectedTimelineClipId: string | null
}): DirectorDeleteTarget | null {
  if (!project) return null
  if (selectedRoutePointId) {
    const character = project.objects.find(
      (object) =>
        object.kind === 'character' &&
        object.motionPath?.keyframes.some((point) => point.id === selectedRoutePointId),
    )
    if (character) {
      return {
        kind: 'route-point',
        characterId: character.id,
        pointId: selectedRoutePointId,
      }
    }
  }
  if (
    selectedCharacterPathId &&
    project.objects.some(
      (object) =>
        object.id === selectedCharacterPathId &&
        object.kind === 'character' &&
        Boolean(object.motionPath?.keyframes.length),
    )
  ) {
    return { kind: 'character-path', characterId: selectedCharacterPathId }
  }
  if (
    selectedTimelineClipId &&
    project.cameraTimeline?.tracks.some((track) =>
      track.clips.some((clip) => clip.id === selectedTimelineClipId),
    )
  ) {
    return { kind: 'timeline-clip', clipId: selectedTimelineClipId }
  }
  if (!selectedObjectId) return null
  const object = project.objects.find((candidate) => candidate.id === selectedObjectId)
  if (!object) return null
  const cameraCount = project.objects.filter((candidate) => candidate.kind === 'camera').length
  if (object.kind === 'camera' && cameraCount <= 1) return null
  return { kind: 'object', objectId: object.id }
}
