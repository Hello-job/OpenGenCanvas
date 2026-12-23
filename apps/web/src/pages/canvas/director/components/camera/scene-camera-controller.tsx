import {
  DEFAULT_DIRECTOR_VIEW_SNAPSHOT,
  DIRECTOR_VIEW_TARGET,
} from '@/pages/canvas/director/presets/camera-presets'
import { rendererFov } from '@/pages/canvas/director/rendering/renderer'
import { useThree } from '@react-three/fiber'
import { useEffect, useRef } from 'react'

import type { DirectorSceneObject, DirectorVector3, DirectorViewMode } from '@/types/director'

type SceneCameraControllerProps = {
  viewMode: DirectorViewMode
  cameraObject: DirectorSceneObject | null
  lookAtPosition: DirectorVector3 | null
  motionPlaying: boolean
}

export function SceneCameraController({
  viewMode,
  cameraObject,
  lookAtPosition,
  motionPlaying,
}: SceneCameraControllerProps) {
  const camera = useThree((state) => state.camera)
  const previousViewModeRef = useRef<DirectorViewMode | null>(null)

  useEffect(() => {
    if (motionPlaying || viewMode === 'plan') return
    if (viewMode === 'camera' && cameraObject) {
      camera.position.set(...cameraObject.position)
      if (lookAtPosition) {
        camera.lookAt(...lookAtPosition)
        camera.rotation.set(
          camera.rotation.x,
          camera.rotation.y,
          cameraObject.rotation[2],
          camera.rotation.order,
        )
      } else {
        camera.rotation.set(...cameraObject.rotation, 'YXZ')
      }
      rendererFov(camera, cameraObject.fov ?? 50)
    } else if (previousViewModeRef.current !== 'director') {
      camera.position.set(...DEFAULT_DIRECTOR_VIEW_SNAPSHOT.position)
      camera.lookAt(...DIRECTOR_VIEW_TARGET)
      rendererFov(camera, DEFAULT_DIRECTOR_VIEW_SNAPSHOT.fov)
    }
    previousViewModeRef.current = viewMode
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }, [camera, cameraObject, lookAtPosition, motionPlaying, viewMode])

  return null
}
