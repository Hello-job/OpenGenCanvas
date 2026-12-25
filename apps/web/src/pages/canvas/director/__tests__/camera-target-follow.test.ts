import { afterEach, describe, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '../scene/defaults'
import type { DirectorDeskProject } from '@/types/director'
import { getDirectorCameraLookAtRotation } from '../presets/camera-presets'
import { useDirectorDeskSessionStore } from '../store/director-session'

import {
  getDirectorSceneCameraRotation,
  getDirectorCameraTransformPatch,
} from '../utils/camera-transform'

function getCamera(project: DirectorDeskProject) {
  const camera = project.objects.find((object) => object.kind === 'camera')
  if (!camera) throw new Error('camera missing')
  return camera
}

afterEach(() => useDirectorDeskSessionStore.getState().close())

describe('摄像机仅在显式选择注视目标时跟随', () => {
  it('手动坐标只设置一次朝向，之后平移机位保持该朝向', () => {
    const project = createDefaultDirectorProject()
    const camera = getCamera(project)
    camera.lookAtTargetId = undefined
    camera.lookAtPosition = [2, 1, -3]
    camera.rotation = getDirectorCameraLookAtRotation(camera.position, camera.lookAtPosition, 0.3)
    const rotation = [...camera.rotation]
    const moved = {
      ...camera,
      ...getDirectorCameraTransformPatch('translate', {
        ...camera,
        position: [7, 3, 5],
      }),
    }

    expect(getDirectorSceneCameraRotation(moved, project.objects)).toEqual(rotation)
  })

  it('手动模式平移后重新打开，继续保留朝向', () => {
    const project = createDefaultDirectorProject()
    const camera = getCamera(project)
    camera.lookAtTargetId = undefined
    camera.lookAtPosition = [0, 1, 0]
    const rotation = [...camera.rotation]
    const session = useDirectorDeskSessionStore.getState()
    session.open('manual-camera', project)
    session.updateObject(camera.id, { position: [4, 3, 6] })
    const saved = useDirectorDeskSessionStore.getState().project
    if (!saved) throw new Error('project missing')
    session.open('manual-camera', saved)
    const reopened = useDirectorDeskSessionStore.getState().project
    if (!reopened) throw new Error('project missing')

    expect(getDirectorSceneCameraRotation(getCamera(reopened), reopened.objects)).toEqual(rotation)
  })

  it('选择角色目标后，机位和角色移动都更新跟随方向', () => {
    const project = createDefaultDirectorProject()
    const camera = getCamera(project)
    camera.lookAtTargetId = 'character-a'
    camera.position = [4, 3, 6]
    const character = project.objects.find((object) => object.id === 'character-a')
    if (!character) throw new Error('character missing')
    character.position = [2, 0, -1]

    expect(getDirectorSceneCameraRotation(camera, project.objects)).toEqual(
      getDirectorCameraLookAtRotation(camera.position, [2, 1, -1]),
    )
  })

  it('默认机位和新增预设机位不会自动绑定角色目标', () => {
    const project = createDefaultDirectorProject()
    expect(getCamera(project).lookAtTargetId).toBeUndefined()
    const session = useDirectorDeskSessionStore.getState()
    session.open('new-camera', project)
    const cameraId = session.addCamera('front-medium')
    const camera = useDirectorDeskSessionStore
      .getState()
      .project?.objects.find((object) => object.id === cameraId)
    expect(camera).toBeDefined()
    expect(camera?.lookAtTargetId).toBeUndefined()
  })

  it('删除正在跟随的角色时保留最后朝向，之后移动机位不再跟随', () => {
    const project = createDefaultDirectorProject()
    const camera = getCamera(project)
    camera.lookAtTargetId = 'character-a'
    const session = useDirectorDeskSessionStore.getState()
    session.open('removed-target', project)
    session.updateObject('character-a', { position: [4, 0, -2] })
    const tracked = useDirectorDeskSessionStore.getState().project
    if (!tracked) throw new Error('project missing')
    const rotation = getDirectorSceneCameraRotation(getCamera(tracked), tracked.objects)
    session.removeObject('character-a')
    session.updateObject(camera.id, { position: [5, 2, 6] })
    const updated = useDirectorDeskSessionStore.getState().project
    if (!updated) throw new Error('project missing')

    expect(getCamera(updated).lookAtTargetId).toBeUndefined()
    expect(getDirectorSceneCameraRotation(getCamera(updated), updated.objects)).toEqual(rotation)
  })
})

it('沿轨迹暂停后，正面特写相对于角色当前站位和行进方向', () => {
  const desk = useDirectorDeskSessionStore.getState()
  desk.open('framing-on-route', createDefaultDirectorProject())
  desk.beginCharacterPathDrawing('character-a')
  desk.addCharacterPathDraftPoint([8, 0, 0])
  desk.finishCharacterPathDrawing()
  desk.setSelectedObjectId('character-a')
  desk.setMotionProgress(0.5)
  const id = desk.addCamera('front-close-up')
  const camera = useDirectorDeskSessionStore.getState().project!.objects.find((o) => o.id === id)!
  expect(camera.position[0]).toBeCloseTo(7)
  expect(camera.position[1]).toBeCloseTo(1.8)
  expect(camera.position[2]).toBeCloseTo(0)
})
