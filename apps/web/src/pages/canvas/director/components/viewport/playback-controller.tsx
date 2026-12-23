import { rendererFov } from '@/pages/canvas/director/rendering/renderer'
import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'
import { Vector3, type PerspectiveCamera } from 'three'

import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { createDirectorCameraPathEvaluator } from '@/pages/canvas/director/utils/camera-motion-path'
import {
  findDirectorCameraTimelineFrame,
  getDirectorTimelineDuration,
} from '@/pages/canvas/director/utils/camera-motion-timeline'
import { getDirectorCameraLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'

export function DirectorPlaybackController({ preview = false }: { preview?: boolean }) {
  const camera = useThree((state) => state.camera) as PerspectiveCamera
  const scene = useThree((state) => state.scene)
  const advanceMotion = useDirectorDeskSessionStore((state) => state.advanceMotion)
  const evaluatorRef = useRef<{
    path: object
    evaluate: ReturnType<typeof createDirectorCameraPathEvaluator>
  } | null>(null)
  const lastProgressRef = useRef(-1)
  const targetPositionRef = useRef(new Vector3())

  useFrame((_, delta) => {
    const before = useDirectorDeskSessionStore.getState()
    const wasPlaying = before.motionPlaying
    if (wasPlaying && !preview) advanceMotion(Math.min(delta, 0.1))
    const state = useDirectorDeskSessionStore.getState()
    if (
      !state.project ||
      (!preview && state.videoExporting && state.videoFrame?.followTimeline === false)
    )
      return
    if (!preview && state.viewMode !== 'camera' && !state.videoExporting) {
      lastProgressRef.current = -1
      return
    }
    if (preview && !wasPlaying && lastProgressRef.current === -1 && state.motionProgress === 0) {
      lastProgressRef.current = 0
      return
    }
    // A dedicated export camera may have just replaced the editor camera at the same time.
    if (
      !wasPlaying &&
      state.motionProgress === lastProgressRef.current &&
      (!state.videoFrame || preview)
    )
      return
    const duration = getDirectorTimelineDuration(state.project)
    if (duration <= 0) return
    const frame = findDirectorCameraTimelineFrame(state.project, state.motionProgress * duration)
    if (!frame) return
    if (evaluatorRef.current?.path !== frame.path) {
      evaluatorRef.current = {
        path: frame.path,
        evaluate: createDirectorCameraPathEvaluator(frame.path),
      }
    }
    const sample = evaluatorRef.current.evaluate.sample(frame.progress)
    if (!sample) return
    camera.position.fromArray(sample.position)
    const targetObject = frame.path.lookAtTargetId
      ? scene.getObjectByName(`director-object-${frame.path.lookAtTargetId}`)
      : null
    if (targetObject) {
      targetObject.getWorldPosition(targetPositionRef.current)
      camera.lookAt(targetPositionRef.current)
    } else {
      camera.lookAt(...getDirectorCameraLookAtPosition(frame.path))
    }
    camera.rotateZ((sample.roll * Math.PI) / 180)
    rendererFov(camera, sample.fov)
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
    lastProgressRef.current = state.motionProgress
  })

  return null
}
