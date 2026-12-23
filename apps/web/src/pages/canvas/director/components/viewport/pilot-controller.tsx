import { rendererFov } from '@/pages/canvas/director/rendering/renderer'
import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'

import type { DirectorSceneObject } from '@/types/director'
import { usePilotInput } from '@/pages/canvas/director/hooks/use-pilot-input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  clampPilotDelta,
  getPilotCameraLookAtPatch,
} from '@/pages/canvas/director/utils/pilot-input'

const MOVE_SPEED = 5
const LOOK_SPEED = 0.0022

type PilotControllerProps = {
  active: boolean
  cameraObject: DirectorSceneObject | null
}

export function PilotController({ active, cameraObject }: PilotControllerProps) {
  const camera = useThree((state) => state.camera)
  const canvas = useThree((state) => state.gl.domElement)
  const inputRef = usePilotInput(active, canvas)
  const updateObject = useDirectorDeskSessionStore((state) => state.updateObject)
  const forwardRef = useRef(camera.position.clone())
  const rightRef = useRef(camera.position.clone())
  const lastCommitRef = useRef(0)

  useFrame(({ clock }, delta) => {
    if (!active || !cameraObject) return
    const input = inputRef.current
    const frameDelta = clampPilotDelta(delta)
    const hasMovement = input.moveX !== 0 || input.moveY !== 0 || input.vertical !== 0
    const hasLook = input.lookX !== 0 || input.lookY !== 0
    const hasZoom = input.zoom !== 0

    camera.rotation.set(
      Math.min(
        Math.max(camera.rotation.x - input.lookY * LOOK_SPEED, -Math.PI / 2 + 0.025),
        Math.PI / 2 - 0.025,
      ),
      camera.rotation.y - input.lookX * LOOK_SPEED,
      camera.rotation.z,
      'YXZ',
    )
    input.lookX = 0
    input.lookY = 0

    const forward = forwardRef.current.set(0, 0, -1).applyQuaternion(camera.quaternion).normalize()
    const right = rightRef.current.set(1, 0, 0).applyQuaternion(camera.quaternion).normalize()
    camera.position.addScaledVector(forward, input.moveY * MOVE_SPEED * frameDelta)
    camera.position.addScaledVector(right, input.moveX * MOVE_SPEED * frameDelta)
    camera.position.setY(camera.position.y + input.vertical * MOVE_SPEED * frameDelta)

    if (input.zoom !== 0) {
      if ('fov' in camera) {
        rendererFov(camera, Math.min(Math.max(camera.fov + input.zoom * 0.012, 10), 120))
        camera.updateProjectionMatrix()
      }
      input.zoom = 0
    }

    const elapsed = clock.elapsedTime * 1000
    if ((hasMovement || hasLook || hasZoom) && elapsed - lastCommitRef.current > 120) {
      lastCommitRef.current = elapsed
      const position = [camera.position.x, camera.position.y, camera.position.z] as const
      const rotation = [camera.rotation.x, camera.rotation.y, camera.rotation.z] as const
      updateObject(cameraObject.id, {
        position: [...position],
        rotation: [...rotation],
        fov: 'fov' in camera ? camera.fov : cameraObject.fov,
        ...getPilotCameraLookAtPatch(hasLook, [...position], [...rotation]),
      })
    }
  })

  return null
}
