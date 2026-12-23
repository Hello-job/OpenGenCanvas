import type {
  DirectorCameraPath,
  DirectorCameraPathPoint,
  DirectorSceneObject,
  DirectorVector3,
} from '@/types/director'
import {
  DIRECTOR_CAMERA_MOTION_PRESETS,
  createDirectorCameraPresetPositions,
  type DirectorCameraMotionPresetId,
} from '@/pages/canvas/director/presets/camera-motion-presets'
import { DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION } from '@/pages/canvas/director/utils/camera-look-at'

// 路径数据创建供画布状态管理使用，保持无 Three.js 依赖。
export function createDirectorCameraPathPoints(
  positions: DirectorVector3[],
  createId: () => string,
): DirectorCameraPathPoint[] {
  return positions.map((position, index) => {
    const previous = positions[Math.max(0, index - 1)] ?? position
    const next = positions[Math.min(positions.length - 1, index + 1)] ?? position
    const tangent: DirectorVector3 = [
      (next[0] - previous[0]) / 6,
      (next[1] - previous[1]) / 6,
      (next[2] - previous[2]) / 6,
    ]
    return {
      id: createId(),
      position,
      inTangent: [-tangent[0], -tangent[1], -tangent[2]],
      outTangent: tangent,
      tangentMode: 'smooth',
      speed: 1,
      roll: 0,
      fov: 50,
    }
  })
}

export function createDirectorCameraPresetPath({
  camera,
  center,
  createdAt,
  createPointId,
  focusObjectId,
  pathId,
  pathNumber,
  presetId,
}: {
  camera: Pick<DirectorSceneObject, 'fov' | 'position'>
  center: DirectorVector3
  createdAt: string
  createPointId: () => string
  focusObjectId?: string
  pathId: string
  pathNumber: number
  presetId: DirectorCameraMotionPresetId
}): DirectorCameraPath {
  const preset = DIRECTOR_CAMERA_MOTION_PRESETS.find((candidate) => candidate.id === presetId)
  const positions = createDirectorCameraPresetPositions(presetId, camera.position, center)
  const pathPositions = presetId === 'orbit' ? positions.slice(0, -1) : positions
  const points = createDirectorCameraPathPoints(pathPositions, createPointId)
  if (presetId === 'dolly-zoom' && points.at(-1)) {
    points[0]!.fov = camera.fov ?? 50
    points[points.length - 1]!.fov = 28
  }
  return {
    id: pathId,
    name: `${preset?.label ?? '预设路径'} ${pathNumber}`,
    points,
    closed: presetId === 'orbit',
    easing: 'ease-in-out',
    lookAtTargetId: focusObjectId,
    lookAtPosition: [...DEFAULT_DIRECTOR_CAMERA_LOOK_AT_POSITION],
    createdAt,
  }
}
