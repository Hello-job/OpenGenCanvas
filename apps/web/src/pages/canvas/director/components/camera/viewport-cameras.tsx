import { OrthographicCamera, PerspectiveCamera } from '@react-three/drei'
import type {
  OrthographicCamera as ThreeOrthographicCamera,
  PerspectiveCamera as ThreePerspectiveCamera,
} from 'three'
import { useThree } from '@react-three/fiber'

import { useLayoutEffect, useRef } from 'react'
import type { DirectorVideoFrame } from '../../rendering/capture'
import { applyCameraCrop } from '../../utils/camera-framing'

export function DirectorExportCamera({ frame }: { frame: DirectorVideoFrame }) {
  const ref = useRef<ThreePerspectiveCamera>(null)
  const { camera: snapshot, crop } = frame
  useLayoutEffect(() => {
    const camera = ref.current
    if (!camera) return
    if (crop) applyCameraCrop(camera, crop)
    else {
      camera.aspect = frame.width / frame.height
      camera.zoom = 1
      camera.clearViewOffset()
    }
    camera.updateProjectionMatrix()
    camera.updateMatrixWorld()
  }, [frame, crop])
  return (
    <PerspectiveCamera
      ref={ref}
      manual
      makeDefault
      near={0.05}
      far={300}
      position={snapshot.position}
      rotation={[...snapshot.rotation, 'YXZ']}
      fov={snapshot.fov}
    />
  )
}

export function DirectorPlanCamera({
  onCamera,
}: {
  onCamera: (camera: ThreeOrthographicCamera | null) => void
}) {
  const height = useThree((s) => s.size.height)
  return (
    <OrthographicCamera
      ref={onCamera}
      makeDefault
      near={0.05}
      far={300}
      position={[0, 24, 0]}
      rotation={[-Math.PI / 2, 0, 0]}
      up={[0, 0, -1]}
      zoom={Math.max(1, height / 4)}
    />
  )
}
