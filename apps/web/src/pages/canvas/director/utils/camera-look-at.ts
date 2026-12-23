import type { DirectorCameraPath, DirectorSceneObject, DirectorVector3 } from '@/types/director'
import { Euler, Vector3 } from 'three'
import { getDirectorLoadedModelBounds } from '@/pages/canvas/director/model-library/generated-model'

export const DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION: DirectorVector3 = [0, 1.2, 0]

export function getDirectorCameraLookAtPosition(
  path: Pick<DirectorCameraPath, 'lookAtPosition'>,
): DirectorVector3 {
  return path.lookAtPosition
    ? [...path.lookAtPosition]
    : [...DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION]
}

const DEFAULT_CAMERA_TARGET_DISTANCE = 10
const CHARACTER_LOOK_AT_HEIGHT = 1

export function getDirectorCameraForwardTarget(
  position: DirectorVector3,
  rotation: DirectorVector3,
  distance = DEFAULT_CAMERA_TARGET_DISTANCE,
): DirectorVector3 {
  const [pitch, yaw] = rotation
  const horizontalLength = Math.cos(pitch) * distance

  return [
    position[0] - Math.sin(yaw) * horizontalLength,
    position[1] + Math.sin(pitch) * distance,
    position[2] - Math.cos(yaw) * horizontalLength,
  ]
}

export function getDirectorObjectLookAtPosition(object: DirectorSceneObject): DirectorVector3 {
  if (object.kind === 'model') {
    const bounds = getDirectorLoadedModelBounds(object)
    if (bounds && !bounds.isEmpty())
      return bounds
        .getCenter(new Vector3())
        .multiply(new Vector3(...object.scale))
        .applyEuler(new Euler(...object.rotation))
        .add(new Vector3(...object.position))
        .toArray()
  }
  return object.kind === 'character'
    ? [
        object.position[0],
        object.position[1] + CHARACTER_LOOK_AT_HEIGHT * object.scale[1],
        object.position[2],
      ]
    : [...object.position]
}

export function getDirectorSceneCameraLookAtPosition(
  camera: DirectorSceneObject,
  objects: DirectorSceneObject[],
): DirectorVector3 {
  const target = camera.lookAtTargetId
    ? objects.find((object) => object.id === camera.lookAtTargetId)
    : undefined

  if (target) return getDirectorObjectLookAtPosition(target)
  if (camera.lookAtPosition) return [...camera.lookAtPosition]
  return getDirectorCameraForwardTarget(camera.position, camera.rotation)
}
