import { Euler, Quaternion, Vector3 } from 'three'

import type {
  DirectorDeskProject,
  DirectorSceneObject,
  DirectorSceneSettings,
  DirectorVector3,
  DirectorTransformMode,
} from '@/types/director'
import {
  getDirectorCameraLookAtRotation,
  type DirectorCameraSnapshot,
} from '../presets/camera-presets'
import { getDirectorObjectLookAtPosition, getDirectorCameraForwardTarget } from './camera-look-at'

export function getDirectorSceneCameraRotation(
  camera: DirectorSceneObject,
  objects: DirectorSceneObject[],
) {
  const target = camera.lookAtTargetId
    ? objects.find((item) => item.id === camera.lookAtTargetId)
    : undefined
  return target
    ? getDirectorCameraLookAtRotation(
        camera.position,
        getDirectorObjectLookAtPosition(target),
        camera.rotation[2],
      )
    : camera.rotation
}

function getSceneQuaternion(scene: DirectorSceneSettings) {
  return new Quaternion().setFromEuler(new Euler(...scene.rotation, 'XYZ'))
}

function toCameraRotation(quaternion: Quaternion): DirectorVector3 {
  const rotation = new Euler().setFromQuaternion(quaternion, 'YXZ')
  return [rotation.x, rotation.y, rotation.z]
}

export function getDirectorCameraWorldTransform(
  camera: DirectorSceneObject,
  project: DirectorDeskProject,
): DirectorCameraSnapshot {
  return cameraToWorld(
    {
      ...camera,
      rotation: getDirectorSceneCameraRotation(camera, project.objects),
      fov: camera.fov ?? 50,
    },
    project.scene,
  )
}

export function cameraToWorld(
  camera: DirectorCameraSnapshot,
  scene: DirectorSceneSettings,
): DirectorCameraSnapshot {
  const sceneRotation = getSceneQuaternion(scene)
  const position = new Vector3(...camera.position)
    .multiplyScalar(scene.scale)
    .applyQuaternion(sceneRotation)
    .add(new Vector3(...scene.position))
  const rotation = new Quaternion().setFromEuler(new Euler(...camera.rotation, 'YXZ'))

  return {
    position: position.toArray(),
    rotation: toCameraRotation(sceneRotation.multiply(rotation)),
    fov: camera.fov,
  }
}

export function getDirectorCameraLocalTransform(
  snapshot: DirectorCameraSnapshot,
  scene: DirectorSceneSettings,
): DirectorCameraSnapshot {
  const inverseRotation = getSceneQuaternion(scene).invert()
  const position = new Vector3(...snapshot.position)
    .sub(new Vector3(...scene.position))
    .applyQuaternion(inverseRotation)
    .divideScalar(scene.scale)
  const rotation = new Quaternion().setFromEuler(new Euler(...snapshot.rotation, 'YXZ'))

  return {
    ...snapshot,
    position: position.toArray(),
    rotation: toCameraRotation(inverseRotation.multiply(rotation)),
  }
}

export function getDirectorCameraTransformPatch(
  mode: DirectorTransformMode,
  transform: Pick<DirectorSceneObject, 'position' | 'rotation' | 'scale'>,
): Partial<DirectorSceneObject> {
  if (mode === 'translate') return { position: transform.position }
  if (mode === 'scale') return { scale: transform.scale }

  // 手动旋转接管朝向，避免预览再次被原注视目标拉回。
  return {
    rotation: transform.rotation,
    lookAtTargetId: undefined,
    lookAtPosition: getDirectorCameraForwardTarget(transform.position, transform.rotation),
  }
}
