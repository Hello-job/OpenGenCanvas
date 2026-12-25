import { rendererFov, rendererZoom } from '../../rendering/renderer'
import { useThree } from '@react-three/fiber'
import { useLayoutEffect, useRef, type RefObject } from 'react'
import type { DirectorDeskProject, DirectorSceneObject, DirectorViewMode } from '@/types/director'
import type { DirectorOrbitControls } from '../viewport/viewport-navigation'
import { DEFAULT_FRAME_SCALE } from '../../utils/camera-framing'
import { getDirectorCameraWorldTransform } from '../../utils/camera-transform'

type SceneCameraControllerProps = {
  viewMode: DirectorViewMode
  cameraObject: DirectorSceneObject | null
  motionPlaying: boolean
  exporting: boolean
  project: DirectorDeskProject
  orbitRef: RefObject<DirectorOrbitControls | null>
}

export function SceneCameraController({
  viewMode,
  cameraObject,
  motionPlaying,
  project,
  orbitRef,
  exporting,
}: SceneCameraControllerProps) {
  const camera = useThree((s) => s.camera)
  const directorFov = useRef(45)
  const previous = useRef<DirectorViewMode>('director')
  useLayoutEffect(() => {
    if (exporting || !('fov' in camera)) return
    const orbit = orbitRef.current
    const returning = previous.current !== 'director' && viewMode === 'director'
    if (previous.current === 'director' && viewMode === 'camera') {
      directorFov.current = camera.fov
      orbit?.saveState()
      if (orbit?.enableDamping) {
        orbit.enableDamping = false
        orbit.update()
        orbit.enableDamping = true
      }
    }
    // The plan and export cameras are separate Three.js objects.
    if (viewMode === 'plan') return
    previous.current = viewMode
    if (viewMode === 'camera') {
      rendererZoom(camera, DEFAULT_FRAME_SCALE)
      if (cameraObject && !motionPlaying) {
        const transform = getDirectorCameraWorldTransform(cameraObject, project)
        camera.position.fromArray(transform.position)
        camera.rotation.set(...transform.rotation, 'YXZ')
        rendererFov(camera, transform.fov)
      }
    } else if (returning) {
      orbit?.reset()
      rendererFov(camera, directorFov.current)
      rendererZoom(camera, 1)
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }, [camera, cameraObject, project, viewMode, motionPlaying, exporting, orbitRef])
  return null
}
