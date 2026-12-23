import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'

import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

const SNAPSHOT_INTERVAL_SECONDS = 0.15

export function DirectorViewSnapshotController() {
  const camera = useThree((state) => state.camera)
  const viewMode = useDirectorDeskSessionStore((state) => state.viewMode)
  const setDirectorViewSnapshot = useDirectorDeskSessionStore(
    (state) => state.setDirectorViewSnapshot,
  )
  const videoExporting = useDirectorDeskSessionStore((state) => state.videoExporting)
  const lastSnapshotTimeRef = useRef(0)

  useFrame(({ clock }) => {
    if (
      viewMode !== 'director' ||
      videoExporting ||
      clock.elapsedTime - lastSnapshotTimeRef.current < SNAPSHOT_INTERVAL_SECONDS
    ) {
      return
    }
    lastSnapshotTimeRef.current = clock.elapsedTime
    const rotation = camera.rotation.clone().reorder('YXZ')
    setDirectorViewSnapshot({
      position: [camera.position.x, camera.position.y, camera.position.z],
      rotation: [rotation.x, rotation.y, rotation.z],
      fov: 'fov' in camera ? camera.fov : 45,
    })
  })

  return null
}
