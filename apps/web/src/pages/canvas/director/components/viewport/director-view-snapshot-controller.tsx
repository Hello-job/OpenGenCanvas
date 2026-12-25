import { useFrame, useThree } from '@react-three/fiber'
import { useRef } from 'react'

import { useDirectorDeskSessionStore } from '../../store/director-session'
import { getDirectorCameraLocalTransform } from '../../utils/camera-transform'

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
    const project = useDirectorDeskSessionStore.getState().project
    if (!project) return
    lastSnapshotTimeRef.current = clock.elapsedTime
    const rotation = camera.rotation.clone().reorder('YXZ')
    // 新机位保存在场景坐标中，避免创建“当前视角”机位时重复叠加场景变换。
    setDirectorViewSnapshot(
      getDirectorCameraLocalTransform(
        {
          position: camera.position.toArray(),
          rotation: [rotation.x, rotation.y, rotation.z],
          fov: 'fov' in camera ? camera.fov : 45,
        },
        project.scene,
      ),
    )
  })

  return null
}
