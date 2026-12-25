import { beforeEach, describe, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/project'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

beforeEach(() => {
  useDirectorDeskSessionStore.getState().close()
})

describe('导演台路径绘制', () => {
  it('使用开始绘制时明确选择的人物作为镜头主体', () => {
    const project = createDefaultDirectorProject()
    const subject = project.objects.find((object) => object.kind === 'character')
    if (!subject) throw new Error('default character missing')

    useDirectorDeskSessionStore.getState().open('camera-drawing-subject', project)
    useDirectorDeskSessionStore.getState().beginCameraPathDrawing({ focusObjectId: subject.id })
    useDirectorDeskSessionStore.getState().addCameraPathDraftPoint([0, 1.5, 0])
    useDirectorDeskSessionStore.getState().addCameraPathDraftPoint([2, 1.5, 0])

    const pathId = useDirectorDeskSessionStore.getState().finishCameraPathDrawing()
    const path = useDirectorDeskSessionStore
      .getState()
      .project?.cameraPaths?.find((candidate) => candidate.id === pathId)

    expect(path?.lookAtTargetId).toBe(subject.id)
    expect(path?.lookAtPosition).toEqual([0, 1.2, 0])
  })

  it('未指定主体时不再静默绑定列表中的第一个人物', () => {
    const project = createDefaultDirectorProject()
    useDirectorDeskSessionStore.getState().open('camera-drawing-without-subject', project)
    useDirectorDeskSessionStore.getState().beginCameraPathDrawing()
    useDirectorDeskSessionStore.getState().addCameraPathDraftPoint([0, 1.5, 0])
    useDirectorDeskSessionStore.getState().addCameraPathDraftPoint([0, 1.5, 2])

    const pathId = useDirectorDeskSessionStore.getState().finishCameraPathDrawing()
    const path = useDirectorDeskSessionStore
      .getState()
      .project?.cameraPaths?.find((candidate) => candidate.id === pathId)

    expect(path?.lookAtTargetId).toBeUndefined()
    expect(path?.lookAtPosition).toEqual([0, 1.2, 0])
  })

  it('人物当前位置作为起点并用连续绘制位置生成移动路径', () => {
    const project = createDefaultDirectorProject()
    const character = project.objects.find((object) => object.kind === 'character')
    if (!character) throw new Error('default character missing')
    character.position = [1, 0, -2]
    useDirectorDeskSessionStore.getState().open('character-path-drawing', project)

    useDirectorDeskSessionStore.getState().beginCharacterPathDrawing(character.id)
    expect(useDirectorDeskSessionStore.getState().characterPathDraft?.points).toEqual([[1, 0, -2]])
    useDirectorDeskSessionStore.getState().addCharacterPathDraftPoint([2, 0, -1])
    useDirectorDeskSessionStore.getState().addCharacterPathDraftPoint([4, 0, 1])

    const pointId = useDirectorDeskSessionStore.getState().finishCharacterPathDrawing()
    const result = useDirectorDeskSessionStore
      .getState()
      .project?.objects.find((object) => object.id === character.id)

    expect(result?.motionPath?.keyframes.map((point) => point.position)).toEqual([
      [1, 0, -2],
      [2, 0, -1],
      [4, 0, 1],
    ])
    expect(result?.motionPath?.interpolation).toBe('smooth')
    expect(pointId).toBe(result?.motionPath?.keyframes.at(-1)?.id)
    expect(useDirectorDeskSessionStore.getState().motionProgress).toBe(0)
    expect(useDirectorDeskSessionStore.getState().selectedCharacterPathId).toBe(character.id)
    expect(useDirectorDeskSessionStore.getState().selectedRoutePointId).toBe(
      result?.motionPath?.keyframes[0]?.id,
    )
    expect(useDirectorDeskSessionStore.getState().characterPathDraft).toBeNull()
  })

  it('删除人物移动路径时保留人物对象', () => {
    const project = createDefaultDirectorProject()
    const character = project.objects.find((object) => object.kind === 'character')
    if (!character) throw new Error('default character missing')
    useDirectorDeskSessionStore.getState().open('remove-character-path', project)
    useDirectorDeskSessionStore.getState().beginCharacterPathDrawing(character.id)
    useDirectorDeskSessionStore.getState().addCharacterPathDraftPoint([2, 0, 1])
    useDirectorDeskSessionStore.getState().finishCharacterPathDrawing()
    useDirectorDeskSessionStore.getState().selectCharacterPath(character.id)

    useDirectorDeskSessionStore.getState().removeCharacterMotionPath(character.id)

    const result = useDirectorDeskSessionStore
      .getState()
      .project?.objects.find((object) => object.id === character.id)
    expect(result).toBeDefined()
    expect(result?.motionPath).toBeUndefined()
    expect(useDirectorDeskSessionStore.getState().selectedCharacterPathId).toBeNull()
  })

  it('预设运镜会等待中心点并围绕点击位置生成路径', () => {
    const project = createDefaultDirectorProject()
    const subject = project.objects.find((object) => object.kind === 'character')
    if (!subject) throw new Error('default character missing')
    useDirectorDeskSessionStore.getState().open('preset-center-drawing', project)
    useDirectorDeskSessionStore.getState().beginCameraPathDrawing({
      focusObjectId: subject.id,
      presetId: 'orbit',
    })

    expect(useDirectorDeskSessionStore.getState().project?.cameraPaths).toHaveLength(0)
    useDirectorDeskSessionStore.getState().addCameraPathDraftPoint([4, 1.5, -3])
    const pathId = useDirectorDeskSessionStore.getState().finishCameraPathDrawing()
    const path = useDirectorDeskSessionStore
      .getState()
      .project?.cameraPaths?.find((candidate) => candidate.id === pathId)

    expect(path?.closed).toBe(true)
    expect(path?.lookAtTargetId).toBe(subject.id)
    expect(path?.points).toHaveLength(8)
    // The first point follows the current camera. Opposite points straddle the clicked center.
    const first = path!.points[0]!.position
    const opposite = path!.points[4]!.position
    expect((first[0] + opposite[0]) / 2).toBeCloseTo(4)
    expect((first[2] + opposite[2]) / 2).toBeCloseTo(-3)
    expect(Math.hypot(first[0] - 4, first[2] + 3)).toBeGreaterThan(0)
  })
})
