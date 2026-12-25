// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { PerspectiveCamera, Scene } from 'three'
import { expect, it, vi } from 'vitest'

import { createDefaultDirectorProject } from '../scene/defaults'
import { DirectorPlaybackController } from '../components/viewport/playback-controller'
import { useDirectorDeskSessionStore as store } from '../store/director-session'

const viewport = { camera: new PerspectiveCamera(), scene: new Scene() }
let tick: (state: typeof viewport, delta: number) => void
vi.mock('@react-three/fiber', () => ({
  useThree: (select: (state: typeof viewport) => unknown) => select(viewport),
  useFrame: (callback: typeof tick) => {
    tick = callback
  },
}))

it('重新进入机位保留已应用构图，拖动时间线和导出时才采样轨迹', async () => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  const root = createRoot(document.createElement('div'))
  const desk = store.getState()
  try {
    desk.open('reentry', createDefaultDirectorProject())
    desk.beginCameraPathDrawing()
    desk.addCameraPathDraftPoint([8, 1, 8])
    desk.addCameraPathDraftPoint([6, 1, 6])
    desk.finishCameraPathDrawing()
    await act(async () => root.render(<DirectorPlaybackController />))
    desk.setViewMode('camera')
    const { activeCameraId } = store.getState().project!
    desk.previewCameraEdit(activeCameraId, { position: [3, 2, 5], fov: 65 })
    desk.saveCameraView()
    desk.setViewMode('director')
    tick(viewport, 0.016)
    desk.setViewMode('camera')
    const saved = store.getState().project!.objects.find((o) => o.id === activeCameraId)!
    viewport.camera.position.fromArray(saved.position)
    viewport.camera.fov = saved.fov!
    tick(viewport, 0.016)
    expect(viewport.camera.position.toArray()).toEqual([3, 2, 5])
    expect(viewport.camera.fov).toBe(65)

    desk.setMotionProgress(1)
    tick(viewport, 0.016)
    expect(viewport.camera.position.toArray()).toEqual([6, 1, 6])
    desk.setMotionProgress(0)
    tick(viewport, 0.016)
    viewport.camera.position.fromArray(saved.position)
    desk.setVideoExporting(true)
    tick(viewport, 0.016)
    expect(viewport.camera.position.toArray()).toEqual([8, 1, 8])
  } finally {
    await act(async () => root.unmount())
    desk.close()
    vi.unstubAllGlobals()
  }
})
