import { describe, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/project'
import { resolveDirectorDeleteTarget } from '@/pages/canvas/director/utils/delete-target'

describe('导演台删除目标', () => {
  it('路线点和角色路径优先于角色对象', () => {
    const project = createDefaultDirectorProject()
    const character = project.objects.find((object) => object.kind === 'character')
    if (!character) throw new Error('default character missing')
    character.motionPath = {
      interpolation: 'linear',
      speedMode: 'uniform',
      keyframes: [
        {
          id: 'route-point-a',
          time: 0,
          position: [...character.position],
          rotation: [...character.rotation],
          actionId: 'walk-cycle',
          facingMode: 'path',
          pointBehavior: 'pass',
          holdSeconds: 0,
          holdAction: 'current',
        },
      ],
    }

    expect(
      resolveDirectorDeleteTarget({
        project,
        selectedCharacterPathId: character.id,
        selectedObjectId: character.id,
        selectedRoutePointId: 'route-point-a',
        selectedTimelineClipId: null,
      }),
    ).toEqual({
      kind: 'route-point',
      characterId: character.id,
      pointId: 'route-point-a',
    })
    expect(
      resolveDirectorDeleteTarget({
        project,
        selectedCharacterPathId: character.id,
        selectedObjectId: character.id,
        selectedRoutePointId: null,
        selectedTimelineClipId: null,
      }),
    ).toEqual({ kind: 'character-path', characterId: character.id })
  })
})
