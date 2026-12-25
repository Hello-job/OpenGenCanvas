import type { DirectorCharacterModelId, DirectorCharacterPoseId } from '@/types/director'
import { getStaticAssetUrl } from '@/pages/canvas/director/scene/static-assets'

const UE4_MANNEQUIN_RIG_REVISION = 'waist-torso-v2-c8e60b64'

export const UE4_MANNEQUIN_MODEL_URL = getStaticAssetUrl(
  `models/ue-mannequin-retopology.glb?v=${UE4_MANNEQUIN_RIG_REVISION}`,
)

const XBOT_MODEL_URL = getStaticAssetUrl('models/characters/xbot.glb')
const ROBOT_EXPRESSIVE_MODEL_URL = getStaticAssetUrl('models/characters/robot-expressive.glb')

export type DirectorCharacterRig = 'procedural' | 'ue4' | 'mixamo' | 'robot'

export type DirectorCharacterModelOption = {
  id: DirectorCharacterModelId
  label: string
  description: string
  rig: DirectorCharacterRig
  url?: string
}

export const directorCharacterModels: readonly DirectorCharacterModelOption[] = [
  {
    id: 'procedural',
    label: '简易素体（模型加载兜底）',
    description: '仅在 UE 或外部模型加载失败时显示',
    rig: 'procedural',
  },
  {
    id: 'ue4-mannequin',
    label: 'UE Mannequin',
    description: '导演台默认蓝色数字人',
    rig: 'ue4',
    url: UE4_MANNEQUIN_MODEL_URL,
  },
  {
    id: 'xbot',
    label: 'Xbot',
    description: 'Three.js Mixamo 标准人物',
    rig: 'mixamo',
    url: XBOT_MODEL_URL,
  },
  {
    id: 'robot-expressive',
    label: 'Robot Expressive',
    description: 'Three.js 表情机器人',
    rig: 'robot',
    url: ROBOT_EXPRESSIVE_MODEL_URL,
  },
]

export const directorSelectableCharacterModels = directorCharacterModels.filter(
  (model) => model.id !== 'procedural',
)

export const directorCharacterPoses: ReadonlyArray<{
  id: DirectorCharacterPoseId
  label: string
}> = [
  { id: 'standing', label: '站立' },
  { id: 't-pose', label: 'T型' },
  { id: 'walk', label: '行走' },
  { id: 'run', label: '跑步' },
  { id: 'sit', label: '坐姿' },
  { id: 'crouch', label: '蹲下' },
  { id: 'kneel-one', label: '单膝跪' },
  { id: 'kneel-two', label: '双膝跪' },
  { id: 'hands-on-hips', label: '叉腰' },
  { id: 'lean', label: '倚靠' },
  { id: 'bow', label: '鞠躬' },
  { id: 'think', label: '思考' },
  { id: 'fight', label: '格斗' },
  { id: 'kick', label: '踢球' },
  { id: 'throw', label: '投掷' },
  { id: 'push', label: '推进' },
  { id: 'wave', label: '招手' },
  { id: 'reach', label: '伸手' },
  { id: 'cross-arms', label: '抱臂' },
  { id: 'phone', label: '看手机' },
]

export function getDirectorCharacterModel(id: DirectorCharacterModelId | undefined) {
  return (
    directorCharacterModels.find((model) => model.id === id) ??
    directorCharacterModels.find((model) => model.id === 'ue4-mannequin') ??
    directorCharacterModels[0]
  )
}
