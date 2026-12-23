import { describe, expect, it } from 'vitest'

import { getPilotCameraLookAtPatch } from '@/pages/canvas/director/utils/pilot-input'

describe('pilot camera input', () => {
  it('鼠标转动镜头时解除原注视目标并保存当前朝向', () => {
    expect(getPilotCameraLookAtPatch(true, [0, 2, 10], [0, 0, 0])).toEqual({
      lookAtTargetId: undefined,
      lookAtPosition: [0, 2, 0],
    })
  })

  it('仅移动机位时继续保留原注视目标', () => {
    expect(getPilotCameraLookAtPatch(false, [0, 2, 10], [0, 0, 0])).toEqual({})
  })
})
