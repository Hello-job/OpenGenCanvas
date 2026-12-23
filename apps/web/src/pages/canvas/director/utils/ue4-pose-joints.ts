import { Euler, Quaternion } from 'three'

import type { DirectorCharacterBodyType } from '@/types/director'
import { getBodyTypePoseLimit } from '@/pages/canvas/director/procedural-character/mannequin-pose'
import { getUe4NeutralPoseBoneRotations } from '@/pages/canvas/director/utils/ue4-mannequin-rig'

type PoseAxis = 'x' | 'y' | 'z'

type PoseAxisBinding = {
  controlKey: string
  max: number
  min: number
  sign: 1 | -1
}

type Ue4PoseJointDefinition = {
  axes: Partial<Record<PoseAxis, PoseAxisBinding>>
  boneName: string
  markerBoneName?: string
}

export const UE4_POSE_JOINTS = {
  body: {
    boneName: 'Bip001_Pelvis_03',
    markerBoneName: 'Bip001_Footsteps_02',
    axes: {
      x: { controlKey: 'body.yaw', min: -90, max: 90, sign: 1 },
      y: { controlKey: 'body.roll', min: -90, max: 90, sign: 1 },
      z: { controlKey: 'body.pitch', min: -90, max: 90, sign: -1 },
    },
  },
  torso: {
    boneName: 'Bip001_Spine_04',
    axes: {
      x: { controlKey: 'torso.yaw', min: -90, max: 90, sign: 1 },
      y: { controlKey: 'torso.roll', min: -90, max: 90, sign: 1 },
      z: { controlKey: 'torso.pitch', min: -90, max: 90, sign: -1 },
    },
  },
  head: {
    boneName: 'Bip001_Head_055',
    axes: {
      x: { controlKey: 'head.yaw', min: -90, max: 90, sign: 1 },
      y: { controlKey: 'head.roll', min: -90, max: 90, sign: 1 },
      z: { controlKey: 'head.pitch', min: -90, max: 90, sign: 1 },
    },
  },
  leftShoulder: {
    boneName: 'Bip001_L_UpperArm_08',
    axes: {
      x: {
        controlKey: 'leftShoulder.twist',
        min: -90,
        max: 90,
        sign: 1,
      },
      y: {
        controlKey: 'leftShoulder.spread',
        min: -90,
        max: 90,
        sign: 1,
      },
      z: {
        controlKey: 'leftShoulder.pitch',
        min: -90,
        max: 90,
        sign: -1,
      },
    },
  },
  rightShoulder: {
    boneName: 'Bip001_R_UpperArm_032',
    axes: {
      x: {
        controlKey: 'rightShoulder.twist',
        min: -90,
        max: 90,
        sign: 1,
      },
      y: {
        controlKey: 'rightShoulder.spread',
        min: -90,
        max: 90,
        sign: 1,
      },
      z: {
        controlKey: 'rightShoulder.pitch',
        min: -90,
        max: 90,
        sign: -1,
      },
    },
  },
  leftElbow: {
    boneName: 'Bip001_L_Forearm_09',
    axes: {
      z: {
        controlKey: 'leftElbow.bend',
        min: 0,
        max: 120,
        sign: -1,
      },
    },
  },
  rightElbow: {
    boneName: 'Bip001_R_Forearm_033',
    axes: {
      z: {
        controlKey: 'rightElbow.bend',
        min: 0,
        max: 120,
        sign: -1,
      },
    },
  },
  leftHip: {
    boneName: 'Bip001_L_Thigh_057',
    axes: {
      x: {
        controlKey: 'leftHip.twist',
        min: -90,
        max: 90,
        sign: 1,
      },
      y: {
        controlKey: 'leftHip.spread',
        min: -90,
        max: 90,
        sign: -1,
      },
      z: {
        controlKey: 'leftHip.pitch',
        min: -90,
        max: 90,
        sign: 1,
      },
    },
  },
  rightHip: {
    boneName: 'Bip001_R_Thigh_061',
    axes: {
      x: {
        controlKey: 'rightHip.twist',
        min: -90,
        max: 90,
        sign: 1,
      },
      y: {
        controlKey: 'rightHip.spread',
        min: -90,
        max: 90,
        sign: -1,
      },
      z: {
        controlKey: 'rightHip.pitch',
        min: -90,
        max: 90,
        sign: 1,
      },
    },
  },
  leftKnee: {
    boneName: 'Bip001_L_Calf_058',
    axes: {
      z: {
        controlKey: 'leftKnee.bend',
        min: 0,
        max: 120,
        sign: -1,
      },
    },
  },
  rightKnee: {
    boneName: 'Bip001_R_Calf_062',
    axes: {
      z: {
        controlKey: 'rightKnee.bend',
        min: 0,
        max: 120,
        sign: -1,
      },
    },
  },
} as const satisfies Record<string, Ue4PoseJointDefinition>

export type Ue4PoseJointId = keyof typeof UE4_POSE_JOINTS

export const UE4_POSE_JOINT_IDS = Object.keys(UE4_POSE_JOINTS) as Ue4PoseJointId[]

const AXES: PoseAxis[] = ['x', 'y', 'z']

export function getUe4PoseMarkerWorldRadius(characterWorldHeight: number) {
  return Math.max(0, characterWorldHeight * 0.028)
}

export function getUe4PoseGizmoSize(projectedCharacterHeight: number) {
  return Math.min(0.82, Math.max(0.12, projectedCharacterHeight / 300))
}

function roundAngle(value: number) {
  return Math.round(value * 10) / 10
}

export function getUe4PoseControlPatch(
  jointId: Ue4PoseJointId,
  boneQuaternion: Quaternion,
  restQuaternion: Quaternion,
  bodyType?: DirectorCharacterBodyType,
) {
  const definition = UE4_POSE_JOINTS[jointId]
  const axes = definition.axes as Ue4PoseJointDefinition['axes']
  const baseQuaternion = restQuaternion.clone()
  const neutralRotation = getUe4NeutralPoseBoneRotations()[definition.boneName]
  if (neutralRotation) {
    baseQuaternion.multiply(new Quaternion().setFromEuler(new Euler(...neutralRotation, 'XYZ')))
  }

  const controlQuaternion = baseQuaternion.invert().multiply(boneQuaternion.clone())
  const controlRotation = new Euler().setFromQuaternion(controlQuaternion, 'XYZ')
  const bodyLimit = getBodyTypePoseLimit(bodyType)
  const patch: Record<string, number> = {}

  AXES.forEach((axis) => {
    const binding = axes[axis]
    if (!binding) return
    const degrees = ((controlRotation[axis] * 180) / Math.PI) * binding.sign
    const min = Math.max(binding.min, -bodyLimit)
    const max = Math.min(binding.max, bodyLimit)
    patch[binding.controlKey] = roundAngle(Math.min(max, Math.max(min, degrees)))
  })

  return patch
}
