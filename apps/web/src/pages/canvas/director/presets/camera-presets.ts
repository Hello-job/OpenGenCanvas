import { Euler, Vector3 } from 'three'
import type { DirectorVector3 } from '@/types/director'

export type DirectorCameraPresetId =
  | 'current-view'
  | 'front-medium'
  | 'front-close-up'
  | 'front-wide'
  | 'side-follow'
  | 'side-wide'
  | 'back-medium'
  | 'overhead-wide'
  | 'overhead-45'
  | 'low-angle'
  | 'low-angle-wide'
  | 'over-shoulder'
  | 'over-shoulder-right'
  | 'bird-eye'
  | 'dutch-angle'

export type DirectorCameraSnapshot = {
  fov: number
  position: DirectorVector3
  rotation: DirectorVector3
}

export type DirectorCameraPreset = {
  fov?: number
  id: DirectorCameraPresetId
  label: string
  positionOffset?: DirectorVector3
  roll?: number
  targetOffset?: DirectorVector3
}

export const directorCameraPresets: readonly DirectorCameraPreset[] = [
  { id: 'current-view', label: '当前视角' },
  {
    id: 'front-medium',
    label: '正面中景',
    positionOffset: [0, 2.1, 5],
    targetOffset: [0, 1.15, 0],
    fov: 42,
  },
  {
    id: 'front-close-up',
    label: '正面特写',
    positionOffset: [0, 1.8, 3],
    targetOffset: [0, 1.5, 0],
    fov: 32,
  },
  {
    id: 'front-wide',
    label: '正面全景',
    positionOffset: [0, 2.7, 9],
    targetOffset: [0, 1, 0],
    fov: 50,
  },
  {
    id: 'side-follow',
    label: '侧面跟拍',
    positionOffset: [5, 1.9, 0],
    targetOffset: [0, 1.15, 0],
    fov: 42,
  },
  {
    id: 'side-wide',
    label: '侧面远景',
    positionOffset: [10, 3.2, 0],
    targetOffset: [0, 1, 0],
    fov: 52,
  },
  {
    id: 'back-medium',
    label: '背面中景',
    positionOffset: [0, 2.1, -5],
    targetOffset: [0, 1.15, 0],
    fov: 42,
  },
  {
    id: 'overhead-wide',
    label: '俯拍全景',
    positionOffset: [0, 10, 2.5],
    targetOffset: [0, 0.6, 0],
    fov: 52,
  },
  {
    id: 'overhead-45',
    label: '45° 俯拍',
    positionOffset: [5.8, 6.5, 5.8],
    targetOffset: [0, 0.8, 0],
    fov: 45,
  },
  {
    id: 'low-angle',
    label: '低角度仰拍',
    positionOffset: [0, 0.4, 4.2],
    targetOffset: [0, 1.65, 0],
    fov: 38,
  },
  {
    id: 'low-angle-wide',
    label: '低角度广角',
    positionOffset: [0, 0.35, 6.5],
    targetOffset: [0, 1.55, 0],
    fov: 68,
  },
  {
    id: 'over-shoulder',
    label: '过肩镜头',
    positionOffset: [1.3, 1.75, 2.25],
    targetOffset: [-0.5, 1.3, 0],
    fov: 38,
  },
  {
    id: 'over-shoulder-right',
    label: '过肩镜头（右）',
    positionOffset: [-1.3, 1.75, 2.25],
    targetOffset: [0.5, 1.3, 0],
    fov: 38,
  },
  {
    id: 'bird-eye',
    label: '鸟瞰',
    positionOffset: [0, 14, 0.01],
    targetOffset: [0, 0, 0],
    fov: 50,
  },
  {
    id: 'dutch-angle',
    label: '荷兰角',
    positionOffset: [4.2, 3.4, 5.5],
    targetOffset: [0, 1, 0],
    fov: 45,
    roll: -0.28,
  },
]

export function getDirectorCameraLookAtRotation(
  position: DirectorVector3,
  target: DirectorVector3,
  roll = 0,
): DirectorVector3 {
  const direction = [
    target[0] - position[0],
    target[1] - position[1],
    target[2] - position[2],
  ] as const
  const length = Math.hypot(...direction) || 1
  const x = direction[0] / length
  const y = direction[1] / length
  const z = direction[2] / length
  return [Math.asin(Math.min(1, Math.max(-1, y))), Math.atan2(-x, -z), roll]
}

export const DIRECTOR_VIEW_TARGET: DirectorVector3 = [0, 0.65, 0]
export const DEFAULT_DIRECTOR_VIEW_SNAPSHOT: DirectorCameraSnapshot = {
  position: [0.65, 2.65, 5.65],
  rotation: getDirectorCameraLookAtRotation([0.65, 2.65, 5.65], DIRECTOR_VIEW_TARGET),
  fov: 45,
}

export function resolveDirectorCameraPreset(
  presetId: DirectorCameraPresetId | undefined,
  focus: Pick<DirectorCameraSnapshot, 'position' | 'rotation'> | undefined,
  currentView: DirectorCameraSnapshot,
): DirectorCameraSnapshot & { label: string } {
  const preset =
    directorCameraPresets.find((item) => item.id === presetId) ??
    directorCameraPresets.find((item) => item.id === 'front-wide')!

  if (preset.id === 'current-view') {
    return { ...currentView, label: preset.label }
  }

  const origin = new Vector3().fromArray(focus?.position ?? [0, 0, 0])
  const orientation = new Euler(...(focus?.rotation ?? [0, 0, 0]))
  const placeOffset = (offset: DirectorVector3): DirectorVector3 =>
    new Vector3(...offset).applyEuler(orientation).add(origin).toArray()
  const position = placeOffset(preset.positionOffset ?? [0, 2.7, 9])
  const target = placeOffset(preset.targetOffset ?? [0, 1, 0])
  return {
    label: preset.label,
    position,
    rotation: getDirectorCameraLookAtRotation(position, target, preset.roll),
    fov: preset.fov ?? 50,
  }
}
