import { readDirectorDocument, storedDirectorProject } from '../scene/document'
import { afterEach, expect, it } from 'vitest'

import { createDefaultDirectorProject } from '../scene/defaults'
import { useDirectorDeskSessionStore as store } from '../store/director-session'

afterEach(() => store.getState().close())

it('取景调整只写入草稿，保存时合并到当前机位', () => {
  const session = store.getState()
  const project = createDefaultDirectorProject()
  session.open('draft', project)
  session.setViewMode('camera')
  const original = store.getState().project
  session.previewCameraEdit(project.activeCameraId, { position: [4, 2, 1] })
  session.previewCameraEdit(project.activeCameraId, { fov: 71 })
  expect(store.getState().project).toBe(original)
  expect(store.getState().dirty).toBe(false)

  session.saveCameraView()
  expect(
    store.getState().project?.objects.find((o) => o.id === project.activeCameraId),
  ).toMatchObject({
    position: [4, 2, 1],
    fov: 71,
  })
  expect(store.getState().cameraViewDraft).toBeNull()
  expect(store.getState().dirty).toBe(true)
})

it('切换机位和退出取景时丢弃未保存的调整', () => {
  const session = store.getState()
  const project = createDefaultDirectorProject()
  session.open('switch', project)
  const other = session.addCamera()!
  session.setViewMode('camera')
  const savedObjects = store.getState().project?.objects
  session.previewCameraEdit(other, { position: [7, 0, 0] })
  session.setActiveCamera(project.activeCameraId)
  expect(store.getState().cameraViewDraft).toBeNull()
  session.previewCameraEdit(project.activeCameraId, { fov: 68 })
  session.setViewMode('director')
  expect(store.getState().cameraViewDraft).toBeNull()
  expect(store.getState().project?.objects).toBe(savedObjects)
})

it('重置只丢弃本次草稿，保持机位视角和上次应用的构图', () => {
  const session = store.getState()
  const project = createDefaultDirectorProject()
  session.open('reset', project)
  session.setViewMode('camera')
  session.previewCameraEdit(project.activeCameraId, { position: [2, 3, 4] })
  session.saveCameraView()
  const applied = store.getState().project
  session.markStaged()
  session.previewCameraEdit(project.activeCameraId, {
    position: [6, 7, 8],
    fov: 75,
  })
  session.resetCameraView()
  expect(store.getState()).toMatchObject({
    cameraViewDraft: null,
    viewMode: 'camera',
    dirty: false,
  })
  expect(store.getState().project).toBe(applied)
})

it('每台机位单独保存取景框，保存一次可整体撤销', () => {
  const desk = store.getState()
  const project = createDefaultDirectorProject()
  const id = project.activeCameraId
  desk.open('framing', project)
  desk.setViewMode('camera')
  const framing = { centerX: 0.61, centerY: 0.44, scale: 0.68, aspect: 1.45 }
  desk.previewCameraEdit(id, { framing, fov: 36 })
  desk.saveCameraView()
  const doc = {
    project: storedDirectorProject(store.getState().project!),
    updatedAt: new Date().toISOString(),
    schemaVersion: 1,
  }
  expect(readDirectorDocument(doc)?.project.objects[0]).toMatchObject({ framing, fov: 36 })
  desk.undo()
  expect(store.getState().project?.objects[0].framing).toBeUndefined()
  desk.redo()
  expect(store.getState().project?.objects[0].framing).toEqual(framing)
  const other = desk.addCamera()!
  expect(store.getState().project?.objects.find((o) => o.id === other)?.framing).toBeUndefined()
  doc.project.objects[0].framing = { ...framing, scale: 0 }
  expect(readDirectorDocument(doc)).toBeNull()
})
