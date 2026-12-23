export {
  createDefaultDirectorDocument,
  createDefaultDirectorProject,
} from '@/pages/canvas/director/scene/defaults'
import type {
  DirectorCharacterBodyType,
  DirectorDeskProject,
  DirectorVector3,
} from '@/types/director'
import { getDirectorCameraLookAtRotation } from '@/pages/canvas/director/presets/camera-presets'
import {
  getDirectorCameraForwardTarget,
  getDirectorCameraLookAtPosition,
} from '@/pages/canvas/director/utils/camera-look-at'

const MISWIRED_GUO_BODY_TYPES: Readonly<Record<string, DirectorCharacterBodyType>> = {
  'guo-skeleton-0040-muscular-male': 'mannequin',
  'guo-skeleton-0044-muscular-female': 'female',
  'guo-skeleton-0043-heavy-male': 'broad',
  'guo-skeleton-0068-stylized-fit-male': 'muscular',
  'guo-skeleton-0049-skinny-male': 'slim',
  'guo-skeleton-0042-teen-fit-male': 'teen',
  'guo-skeleton-0051-anime-child-boy': 'child',
  'guo-skeleton-0061-chibi-male': 'chibi',
}

const LEGACY_DEFAULT_CAMERA_POSITION: [number, number, number] = [7, 4.5, 8]
const LEGACY_DEFAULT_CAMERA_ROTATION: [number, number, number] = [0, -0.7, 0]
const DEFAULT_CAMERA_POSITION: [number, number, number] = [0, 2.7, 9]
const DEFAULT_CAMERA_TARGET: [number, number, number] = [0, 1, 0]
const LEGACY_CORRECTED_CAMERA_ROTATION = getDirectorCameraLookAtRotation(
  LEGACY_DEFAULT_CAMERA_POSITION,
  [0, 1.2, 0],
)

function matchesVector(value: readonly number[], expected: readonly number[]) {
  return value.every((item, index) => item === expected[index])
}

export function cloneDirectorProject(project: DirectorDeskProject) {
  const clone = structuredClone(project)

  return {
    ...clone,
    aspectRatio: clone.aspectRatio ?? 'auto',
    cameraShots: clone.cameraShots ?? [],
    timelineDuration: clone.timelineDuration ?? 6,
    cameraPaths: (clone.cameraPaths ?? []).map((path) => ({
      ...path,
      lookAtPosition: getDirectorCameraLookAtPosition(path),
    })),
    cameraTimeline: clone.cameraTimeline ?? { tracks: [] },
    objects: clone.objects.map((object) => {
      if (
        object.kind === 'camera' &&
        matchesVector(object.position, LEGACY_DEFAULT_CAMERA_POSITION) &&
        (matchesVector(object.rotation, LEGACY_DEFAULT_CAMERA_ROTATION) ||
          matchesVector(object.rotation, LEGACY_CORRECTED_CAMERA_ROTATION))
      ) {
        const migratedCamera = {
          ...object,
          position: DEFAULT_CAMERA_POSITION,
          rotation: getDirectorCameraLookAtRotation(DEFAULT_CAMERA_POSITION, DEFAULT_CAMERA_TARGET),
        }
        return migratedCamera.lookAtTargetId || migratedCamera.lookAtPosition
          ? migratedCamera
          : {
              ...migratedCamera,
              lookAtPosition: [...DEFAULT_CAMERA_TARGET] as DirectorVector3,
            }
      }
      if (object.kind === 'camera') {
        return object.lookAtTargetId || object.lookAtPosition
          ? object
          : {
              ...object,
              lookAtPosition: getDirectorCameraForwardTarget(object.position, object.rotation),
            }
      }
      if (object.kind !== 'character') return object
      const recoveredBodyType = object.characterModelId
        ? MISWIRED_GUO_BODY_TYPES[String(object.characterModelId)]
        : undefined
      const shouldUseUe4Model =
        recoveredBodyType !== undefined || object.characterModelId === 'procedural'
      return {
        ...object,
        characterModelId: shouldUseUe4Model
          ? 'ue4-mannequin'
          : (object.characterModelId ?? 'ue4-mannequin'),
        characterBodyType: recoveredBodyType ?? object.characterBodyType ?? 'mannequin',
        characterPoseId: object.characterPoseId ?? 'standing',
        characterActionId: object.characterActionId ?? 'none',
      }
    }),
  }
}
