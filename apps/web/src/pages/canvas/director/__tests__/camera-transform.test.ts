import { afterEach, describe, expect, it } from 'vitest'
import { Euler, Group, PerspectiveCamera, Quaternion, Vector3 } from 'three'

import { createDefaultDirectorProject } from '../scene/defaults'
import type { DirectorDeskProject, DirectorVector3 } from '@/types/director'
import { useDirectorDeskSessionStore } from '../store/director-session'

import { getDirectorCameraLookAtRotation } from '../presets/camera-presets'
import {
  getDirectorSceneCameraRotation,
  getDirectorCameraLocalTransform,
  getDirectorCameraTransformPatch,
  getDirectorCameraWorldTransform,
} from '../utils/camera-transform'

function getCamera(project: DirectorDeskProject) {
  const camera = project.objects.find((object) => object.kind === 'camera')
  if (!camera) throw new Error('camera missing')
  return camera
}

function getSessionProject() {
  const project = useDirectorDeskSessionStore.getState().project
  if (!project) throw new Error('project missing')
  return project
}

function getQuaternion(rotation: DirectorVector3) {
  return new Quaternion().setFromEuler(new Euler(...rotation, 'YXZ'))
}

function createTrackingProject() {
  const project = createDefaultDirectorProject()
  getCamera(project).lookAtTargetId = 'character-a'
  return project
}

afterEach(() => {
  useDirectorDeskSessionStore.getState().close()
})

describe('导演台摄像机模型与取景变换', () => {
  it('移动机位后模型和取景均对准目标，而不沿用旧旋转', () => {
    const project = createTrackingProject()
    const camera = getCamera(project)
    camera.position = [4, 3, 6]
    camera.rotation = [0.4, -0.8, 0.3]

    const expected = new PerspectiveCamera()
    expected.position.fromArray(camera.position)
    expected.lookAt(0, 1, 0)
    expected.rotateZ(camera.rotation[2])

    const model = new Group()
    model.rotation.set(...getDirectorSceneCameraRotation(camera, project.objects), 'YXZ')
    const preview = getDirectorCameraWorldTransform(camera, project)

    expect(model.quaternion.angleTo(expected.quaternion)).toBeLessThan(1e-7)
    expect(getQuaternion(preview.rotation).angleTo(model.quaternion)).toBeLessThan(1e-7)
    expect(getQuaternion(camera.rotation).angleTo(model.quaternion)).toBeGreaterThan(0.1)
  })

  it('角色移动后，模型和预览使用同一个更新后的注视方向', () => {
    const project = createTrackingProject()
    const camera = getCamera(project)
    const character = project.objects.find((object) => object.kind === 'character')
    if (!character) throw new Error('character missing')
    character.position = [3, 2, -1]
    character.scale = [1, 2, 1]

    const rotation = getDirectorSceneCameraRotation(camera, project.objects)
    const forward = new Vector3(0, 0, -1).applyQuaternion(getQuaternion(rotation))
    const expected = new Vector3(3, 4, -1).sub(new Vector3(...camera.position)).normalize()

    expect(forward.distanceTo(expected)).toBeLessThan(1e-7)
    expect(
      getQuaternion(getDirectorCameraWorldTransform(camera, project).rotation).angleTo(
        getQuaternion(rotation),
      ),
    ).toBeLessThan(1e-7)
  })

  it('手动旋转解除角色锁定，移动原目标和重新打开都保持新朝向', () => {
    useDirectorDeskSessionStore.getState().open('camera-rotation', createTrackingProject())
    const camera = getCamera(getSessionProject())
    const rotation: DirectorVector3 = [-0.25, 0.9, 0.35]
    const patch = getDirectorCameraTransformPatch('rotate', {
      ...camera,
      rotation,
    })
    useDirectorDeskSessionStore.getState().updateObject(camera.id, patch)
    useDirectorDeskSessionStore.getState().updateObject('character-a', { position: [8, 0, 5] })

    const project = getSessionProject()
    const updatedCamera = getCamera(project)
    expect(updatedCamera.lookAtTargetId).toBeUndefined()
    expect(
      getQuaternion(getDirectorCameraWorldTransform(updatedCamera, project).rotation).angleTo(
        getQuaternion(rotation),
      ),
    ).toBeLessThan(1e-7)

    useDirectorDeskSessionStore.getState().open('camera-rotation', project)
    const reopened = getSessionProject()
    expect(
      getQuaternion(
        getDirectorCameraWorldTransform(getCamera(reopened), reopened).rotation,
      ).angleTo(getQuaternion(rotation)),
    ).toBeLessThan(1e-7)
  })

  it.each(['translate', 'scale'] as const)('%s 控件不会意外解除已选择的注视目标', (mode) => {
    const project = createTrackingProject()
    const camera = getCamera(project)
    const patch = getDirectorCameraTransformPatch(mode, {
      position: [3, 2, 7],
      rotation: [0.2, 0.4, 0.1],
      scale: [2, 2, 2],
    })

    expect(patch).not.toHaveProperty('lookAtTargetId')
    expect(patch).not.toHaveProperty('lookAtPosition')
    expect(patch).not.toHaveProperty('rotation')
    const movedCamera = { ...camera, ...patch }
    const expected = new PerspectiveCamera()
    expected.position.fromArray(movedCamera.position)
    expected.lookAt(0, 1, 0)
    const transform = getDirectorCameraWorldTransform(movedCamera, project)
    expect(getQuaternion(transform.rotation).angleTo(expected.quaternion)).toBeLessThan(1e-7)
  })

  it('场景变换后预览与场景中摄像机的世界位置及滚转一致', () => {
    const project = createTrackingProject()
    project.scene = {
      ...project.scene,
      position: [2, -1, 4],
      rotation: [0.3, 0.6, -0.2],
      scale: 1.7,
    }
    const camera = getCamera(project)
    camera.position = [4, 3, 6]
    camera.rotation[2] = 0.45

    const scene = new Group()
    scene.position.fromArray(project.scene.position)
    scene.rotation.set(...project.scene.rotation, 'XYZ')
    scene.scale.setScalar(project.scene.scale)
    const model = new Group()
    model.position.fromArray(camera.position)
    const expected = new PerspectiveCamera()
    expected.position.fromArray(camera.position)
    expected.lookAt(0, 1, 0)
    expected.rotateZ(camera.rotation[2])
    model.quaternion.copy(expected.quaternion)
    scene.add(model)
    scene.updateMatrixWorld(true)

    const transform = getDirectorCameraWorldTransform(camera, project)
    expect(
      new Vector3(...transform.position).distanceTo(model.getWorldPosition(new Vector3())),
    ).toBeLessThan(1e-7)
    expect(
      getQuaternion(transform.rotation).angleTo(model.getWorldQuaternion(new Quaternion())),
    ).toBeLessThan(1e-7)

    const local = getDirectorCameraLocalTransform(transform, project.scene)
    expect(new Vector3(...local.position).distanceTo(new Vector3(...camera.position))).toBeLessThan(
      1e-7,
    )
    expect(getQuaternion(local.rotation).angleTo(expected.quaternion)).toBeLessThan(1e-7)
  })

  it('手动坐标、无目标和目标缺失时仍保留正确的偏航、俯仰及滚转', () => {
    const project = createDefaultDirectorProject()
    const camera = getCamera(project)
    camera.lookAtTargetId = undefined
    camera.lookAtPosition = [2, 4, -3]
    camera.rotation = getDirectorCameraLookAtRotation(camera.position, camera.lookAtPosition, 0.4)
    const expected = new PerspectiveCamera()
    expected.position.fromArray(camera.position)
    expected.lookAt(...camera.lookAtPosition)
    expected.rotateZ(0.4)
    expect(
      getQuaternion(getDirectorCameraWorldTransform(camera, project).rotation).angleTo(
        expected.quaternion,
      ),
    ).toBeLessThan(1e-7)

    camera.lookAtPosition = undefined
    camera.lookAtTargetId = 'removed-target'
    camera.rotation = [0.3, 0.8, -0.2]
    expect(getDirectorSceneCameraRotation(camera, project.objects)).toEqual(camera.rotation)
  })

  it('场景变换后从当前视角新增机位，取景仍保持原视口的位置与朝向', () => {
    const project = createDefaultDirectorProject()
    project.scene = {
      ...project.scene,
      position: [3, 1, -2],
      rotation: [0.1, 0.6, -0.3],
      scale: 1.8,
    }
    const snapshot = {
      position: [8, 6, 10] as DirectorVector3,
      rotation: [-0.2, 0.8, 0.3] as DirectorVector3,
      fov: 42,
    }
    const session = useDirectorDeskSessionStore.getState()
    session.open('camera-current-view', project)
    session.setDirectorViewSnapshot(getDirectorCameraLocalTransform(snapshot, project.scene))
    const cameraId = session.addCamera('current-view')
    const updatedProject = getSessionProject()
    const camera = updatedProject.objects.find((object) => object.id === cameraId)
    if (!camera) throw new Error('camera missing')

    const transform = getDirectorCameraWorldTransform(camera, updatedProject)
    expect(
      new Vector3(...transform.position).distanceTo(new Vector3(...snapshot.position)),
    ).toBeLessThan(1e-7)
    expect(
      getQuaternion(transform.rotation).angleTo(getQuaternion(snapshot.rotation)),
    ).toBeLessThan(1e-7)
    expect(transform.fov).toBe(snapshot.fov)
  })
})
