import { Euler, Quaternion, type Object3D } from 'three'

import type { DirectorCharacterBodyType } from '@/types/director'
import {
  getUe4BodyBoneScales,
  getUe4NeutralPoseBoneRotations,
  getUe4PoseBonePositionOffsets,
  getUe4PoseBoneRotations,
} from '@/pages/canvas/director/utils/ue4-mannequin-rig'

export interface Ue4RestBoneTransform {
  position: [number, number, number]
  quaternion: [number, number, number, number]
  scale: [number, number, number]
}

export type Ue4RestPose = Record<string, Ue4RestBoneTransform>

type ApplyUe4RestPoseAndRigOptions = {
  bodyType?: DirectorCharacterBodyType
  controls: Record<string, number>
  restPose: Ue4RestPose
}

function isBone(object: Object3D): object is Object3D & { isBone: true } {
  return 'isBone' in object && object.isBone === true
}

function applyRotationOffset(object: Object3D, rotation: [number, number, number]) {
  object.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...rotation)))
}

export function captureUe4RestPose(scene: Object3D): Ue4RestPose {
  const restPose: Ue4RestPose = {}
  scene.traverse((object) => {
    if (!isBone(object)) return
    restPose[object.name] = {
      position: [object.position.x, object.position.y, object.position.z],
      quaternion: [
        object.quaternion.x,
        object.quaternion.y,
        object.quaternion.z,
        object.quaternion.w,
      ],
      scale: [object.scale.x, object.scale.y, object.scale.z],
    }
  })
  return restPose
}

export function applyUe4RestPoseAndRig(
  scene: Object3D,
  { bodyType = 'mannequin', controls, restPose }: ApplyUe4RestPoseAndRigOptions,
) {
  const bodyScales = getUe4BodyBoneScales(bodyType)
  const positionOffsets = getUe4PoseBonePositionOffsets(controls)
  const neutralRotations = getUe4NeutralPoseBoneRotations()
  const poseRotations = getUe4PoseBoneRotations(controls, bodyType)

  scene.traverse((object) => {
    if (!isBone(object)) return
    const rest = restPose[object.name]
    if (!rest) return

    object.position.fromArray(rest.position)
    object.quaternion.fromArray(rest.quaternion)
    object.scale.fromArray(rest.scale)

    const positionOffset = positionOffsets[object.name]
    if (positionOffset) {
      object.position.set(
        rest.position[0] + positionOffset[0],
        rest.position[1] + positionOffset[1],
        rest.position[2] + positionOffset[2],
      )
    }

    const scale = bodyScales[object.name]
    if (scale) {
      object.scale.set(rest.scale[0] * scale[0], rest.scale[1] * scale[1], rest.scale[2] * scale[2])
    }

    const neutralRotation = neutralRotations[object.name]
    if (neutralRotation) applyRotationOffset(object, neutralRotation)
    const rotation = poseRotations[object.name]
    if (rotation) applyRotationOffset(object, rotation)
  })
}
