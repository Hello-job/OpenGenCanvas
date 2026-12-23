import { describe, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/project'
import type { DirectorCameraPath } from '@/types/director'
import { moveDirectorCameraPathMutation } from '@/pages/canvas/director/utils/camera-motion-mutations'
import { moveCharacterRouteMutation } from '@/pages/canvas/director/utils/character-route-mutations'
import {
  getDirectorPathCenter,
  translateDirectorPathPositions,
} from '@/pages/canvas/director/utils/path-center'

describe('导演台路径中心', () => {
  it('整体平移后保持各点的相对位置', () => {
    const positions = translateDirectorPathPositions(
      [
        [0, 0, 0],
        [2, 2, 4],
      ],
      [5, 3, 8],
    )

    expect(positions).toEqual([
      [4, 2, 6],
      [6, 4, 10],
    ])
    expect(getDirectorPathCenter(positions)).toEqual([5, 3, 8])
  })

  it('移动运镜路径时不改变独立注视点', () => {
    const project = createDefaultDirectorProject()
    const path: DirectorCameraPath = {
      id: 'camera-path',
      name: 'Path',
      closed: false,
      easing: 'linear',
      createdAt: '2026-01-01T00:00:00.000Z',
      lookAtPosition: [0, 1.2, 0],
      points: [
        {
          id: 'p1',
          position: [0, 0, 0],
          inTangent: [0, 0, 0],
          outTangent: [0, 0, 0],
          tangentMode: 'smooth',
          speed: 1,
          roll: 0,
          fov: 50,
        },
        {
          id: 'p2',
          position: [2, 0, 2],
          inTangent: [0, 0, 0],
          outTangent: [0, 0, 0],
          tangentMode: 'smooth',
          speed: 1,
          roll: 0,
          fov: 50,
        },
      ],
    }
    project.cameraPaths = [path]

    const result = moveDirectorCameraPathMutation(project, path.id, [5, 1, 6]).cameraPaths?.[0]

    expect(result?.points.map((point) => point.position)).toEqual([
      [4, 1, 5],
      [6, 1, 7],
    ])
    expect(result?.lookAtPosition).toEqual([0, 1.2, 0])
  })

  it('角色路径可以通过中心整体平移', () => {
    const project = createDefaultDirectorProject()
    const character = project.objects.find((object) => object.kind === 'character')
    if (!character) throw new Error('default character missing')
    character.motionPath = {
      interpolation: 'smooth',
      speedMode: 'uniform',
      keyframes: [
        {
          id: 'p1',
          time: 0,
          position: [0, 0, 0],
          rotation: [0, 0, 0],
          facingMode: 'path',
          pointBehavior: 'pass',
          holdSeconds: 0,
          holdAction: 'current',
        },
        {
          id: 'p2',
          time: 1,
          position: [2, 0, 2],
          rotation: [0, 0, 0],
          facingMode: 'path',
          pointBehavior: 'pass',
          holdSeconds: 0,
          holdAction: 'current',
        },
      ],
    }

    const result = moveCharacterRouteMutation(project.objects, character.id, [3, 0, 4]).find(
      (object) => object.id === character.id,
    )

    expect(result?.motionPath?.keyframes.map((point) => point.position)).toEqual([
      [2, 0, 3],
      [4, 0, 5],
    ])
  })
})
