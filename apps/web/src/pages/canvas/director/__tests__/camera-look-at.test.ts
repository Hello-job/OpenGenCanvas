import { describe, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/project'
import { getDirectorCameraLookAtRotation } from '@/pages/canvas/director/presets/camera-presets'
import {
  getDirectorCameraForwardTarget,
  getDirectorSceneCameraLookAtPosition,
} from '@/pages/canvas/director/utils/camera-look-at'

describe('director scene camera look-at', () => {
  it('角色目标使用角色上半身位置', () => {
    const project = createDefaultDirectorProject()
    const camera = project.objects.find((object) => object.kind === 'camera')

    expect(camera).toBeTruthy()
    if (!camera) return

    expect(getDirectorSceneCameraLookAtPosition(camera, project.objects)).toEqual([0, 1, 0])
  })

  it('手动坐标优先作为相机注视点', () => {
    const project = createDefaultDirectorProject()
    const camera = project.objects.find((object) => object.kind === 'camera')

    expect(camera).toBeTruthy()
    if (!camera) return

    const manualCamera = {
      ...camera,
      lookAtTargetId: undefined,
      lookAtPosition: [2, 3, 4] as [number, number, number],
    }
    expect(getDirectorSceneCameraLookAtPosition(manualCamera, project.objects)).toEqual([2, 3, 4])
  })

  it('旧相机可从原旋转推导等价的手动注视点', () => {
    const position: [number, number, number] = [3, 2, 8]
    const rotation = getDirectorCameraLookAtRotation(position, [0, 1, 0])
    const target = getDirectorCameraForwardTarget(position, rotation)
    const restoredRotation = getDirectorCameraLookAtRotation(position, target)

    expect(restoredRotation[0]).toBeCloseTo(rotation[0])
    expect(restoredRotation[1]).toBeCloseTo(rotation[1])
  })
})
