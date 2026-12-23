import { Euler, Quaternion, type Object3D } from 'three'

import type { DirectorCharacterPoseId, DirectorVector3 } from '@/types/director'
import type { DirectorCharacterRig } from '@/pages/canvas/director/model-library/character-models'
import { getDirectorCharacterPose } from '@/pages/canvas/director/presets/pose-presets'

type RigJoint =
  | 'body'
  | 'torso'
  | 'head'
  | 'leftShoulder'
  | 'rightShoulder'
  | 'leftElbow'
  | 'rightElbow'
  | 'leftHand'
  | 'rightHand'
  | 'leftHip'
  | 'rightHip'
  | 'leftKnee'
  | 'rightKnee'
  | 'leftFoot'
  | 'rightFoot'

const restRotations = new WeakMap<Object3D, Quaternion>()

const rigBoneNames: Record<
  Exclude<DirectorCharacterRig, 'procedural'>,
  Record<RigJoint, string[]>
> = {
  ue4: {
    body: ['Bip001 Pelvis_03'],
    torso: ['Bip001 Spine_04'],
    head: ['Bip001 Head_055'],
    leftShoulder: ['Bip001 L UpperArm_08'],
    rightShoulder: ['Bip001 R UpperArm_032'],
    leftElbow: ['Bip001 L Forearm_09'],
    rightElbow: ['Bip001 R Forearm_033'],
    leftHand: ['Bip001 L Hand_010'],
    rightHand: ['Bip001 R Hand_034'],
    leftHip: ['Bip001 L Thigh_057'],
    rightHip: ['Bip001 R Thigh_061'],
    leftKnee: ['Bip001 L Calf_058'],
    rightKnee: ['Bip001 R Calf_062'],
    leftFoot: ['Bip001 L Foot_059'],
    rightFoot: ['Bip001 R Foot_063'],
  },
  mixamo: {
    body: ['mixamorig:Hips', 'mixamorigHips'],
    torso: ['mixamorig:Spine2', 'mixamorigSpine2'],
    head: ['mixamorig:Head', 'mixamorigHead'],
    leftShoulder: ['mixamorig:LeftArm', 'mixamorigLeftArm'],
    rightShoulder: ['mixamorig:RightArm', 'mixamorigRightArm'],
    leftElbow: ['mixamorig:LeftForeArm', 'mixamorigLeftForeArm'],
    rightElbow: ['mixamorig:RightForeArm', 'mixamorigRightForeArm'],
    leftHand: ['mixamorig:LeftHand', 'mixamorigLeftHand'],
    rightHand: ['mixamorig:RightHand', 'mixamorigRightHand'],
    leftHip: ['mixamorig:LeftUpLeg', 'mixamorigLeftUpLeg'],
    rightHip: ['mixamorig:RightUpLeg', 'mixamorigRightUpLeg'],
    leftKnee: ['mixamorig:LeftLeg', 'mixamorigLeftLeg'],
    rightKnee: ['mixamorig:RightLeg', 'mixamorigRightLeg'],
    leftFoot: ['mixamorig:LeftFoot', 'mixamorigLeftFoot'],
    rightFoot: ['mixamorig:RightFoot', 'mixamorigRightFoot'],
  },
  robot: {
    body: ['Hips', 'Body'],
    torso: ['Torso', 'Abdomen'],
    head: ['Head'],
    leftShoulder: ['UpperArm.L'],
    rightShoulder: ['UpperArm.R'],
    leftElbow: ['LowerArm.L'],
    rightElbow: ['LowerArm.R'],
    leftHand: ['Palm2.L', 'Palm1.L'],
    rightHand: ['Palm2.R', 'Palm1.R'],
    leftHip: ['UpperLeg.L'],
    rightHip: ['UpperLeg.R'],
    leftKnee: ['LowerLeg.L'],
    rightKnee: ['LowerLeg.R'],
    leftFoot: ['Foot.L'],
    rightFoot: ['Foot.R'],
  },
}

const degrees = (value: number) => (value * Math.PI) / 180

const neutralRotations: Partial<
  Record<Exclude<DirectorCharacterRig, 'procedural'>, Partial<Record<RigJoint, DirectorVector3>>>
> = {
  ue4: {
    leftShoulder: [0, degrees(25), 0],
    rightShoulder: [0, degrees(-25), 0],
    leftElbow: [0, 0, degrees(25)],
    rightElbow: [0, 0, degrees(25)],
  },
  mixamo: {
    leftShoulder: [0, 0, degrees(-58)],
    rightShoulder: [0, 0, degrees(58)],
    leftElbow: [0, 0, degrees(-8)],
    rightElbow: [0, 0, degrees(8)],
  },
  robot: {
    leftShoulder: [0, 0, degrees(-52)],
    rightShoulder: [0, 0, degrees(52)],
  },
}

function canonicalBoneName(name: string) {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '')
}

function resolveRigBones(scene: Object3D, rig: Exclude<DirectorCharacterRig, 'procedural'>) {
  const candidates = new Map<string, Object3D>()
  scene.traverse((object) => {
    candidates.set(canonicalBoneName(object.name), object)
  })

  return Object.entries(rigBoneNames[rig]).flatMap(([joint, names]) => {
    const bone = names.map((name) => candidates.get(canonicalBoneName(name))).find(Boolean)
    return bone ? [{ joint: joint as RigJoint, bone }] : []
  })
}

function control(controls: Record<string, number>, key: string) {
  return degrees(controls[key] ?? 0)
}

function getUe4Rotation(joint: RigJoint, controls: Record<string, number>): DirectorVector3 {
  if (joint === 'body' || joint === 'torso') {
    return [
      control(controls, `${joint}.yaw`),
      control(controls, `${joint}.roll`),
      -control(controls, `${joint}.pitch`),
    ]
  }
  if (joint === 'head') {
    return [
      control(controls, 'head.yaw'),
      control(controls, 'head.roll'),
      control(controls, 'head.pitch'),
    ]
  }
  if (joint === 'leftShoulder' || joint === 'rightShoulder') {
    return [
      control(controls, `${joint}.twist`),
      control(controls, `${joint}.spread`),
      -control(controls, `${joint}.pitch`),
    ]
  }
  if (joint === 'leftHip' || joint === 'rightHip') {
    return [
      control(controls, `${joint}.twist`),
      -control(controls, `${joint}.spread`),
      control(controls, `${joint}.pitch`),
    ]
  }
  if (
    joint === 'leftElbow' ||
    joint === 'rightElbow' ||
    joint === 'leftKnee' ||
    joint === 'rightKnee'
  ) {
    return [0, 0, -control(controls, `${joint}.bend`)]
  }
  return [
    control(controls, `${joint}.twist`),
    control(controls, `${joint}.roll`),
    control(controls, `${joint}.pitch`),
  ]
}

function getGenericRotation(joint: RigJoint, controls: Record<string, number>): DirectorVector3 {
  const bendJoint = joint.includes('Elbow') || joint.includes('Knee')
  const pitch = control(controls, `${joint}.${bendJoint ? 'bend' : 'pitch'}`)
  const yaw = control(controls, `${joint}.yaw`) || control(controls, `${joint}.twist`)
  const roll = control(controls, `${joint}.roll`) || control(controls, `${joint}.spread`)

  if (joint === 'leftShoulder' || joint === 'leftHip') {
    return [yaw, pitch, roll]
  }
  if (joint === 'rightShoulder' || joint === 'rightHip') {
    return [yaw, pitch, -roll]
  }
  if (joint === 'leftElbow' || joint === 'leftKnee') {
    return [0, pitch, 0]
  }
  if (joint === 'rightElbow' || joint === 'rightKnee') {
    return [0, -pitch, 0]
  }
  return [pitch, yaw, roll]
}

export function captureCharacterPoseRest(scene: Object3D, rig: DirectorCharacterRig) {
  if (rig === 'procedural') return
  resolveRigBones(scene, rig).forEach(({ bone }) => {
    if (!restRotations.has(bone)) {
      restRotations.set(bone, bone.quaternion.clone())
    }
  })
}

export function applyCharacterPose(
  scene: Object3D,
  rig: DirectorCharacterRig,
  poseId: DirectorCharacterPoseId,
  poseControls: Record<string, number> = {},
) {
  if (rig === 'procedural') return
  const resolvedBones = resolveRigBones(scene, rig)
  captureCharacterPoseRest(scene, rig)
  const isRawRestPose = poseId === 'default'
  const controls = isRawRestPose
    ? {}
    : {
        ...getDirectorCharacterPose(poseId).controls,
        ...poseControls,
      }

  resolvedBones.forEach(({ joint, bone }) => {
    const rest = restRotations.get(bone)
    if (!rest) return
    bone.quaternion.copy(rest)

    const neutral = isRawRestPose ? undefined : neutralRotations[rig]?.[joint]
    if (neutral) {
      bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...neutral)))
    }

    const rotation =
      rig === 'ue4' ? getUe4Rotation(joint, controls) : getGenericRotation(joint, controls)
    bone.quaternion.multiply(new Quaternion().setFromEuler(new Euler(...rotation)))
  })
  scene.updateMatrixWorld(true)
}
