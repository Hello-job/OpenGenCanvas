import { OrthographicCamera, PerspectiveCamera } from '@react-three/drei'
import type { OrthographicCamera as ThreeOrthographicCamera } from 'three'
import { useThree } from '@react-three/fiber'

import type { DirectorCameraSnapshot } from '@/pages/canvas/director/presets/camera-presets'

export function DirectorExportCamera({ snapshot }: { snapshot: DirectorCameraSnapshot }) {
  return (
    <PerspectiveCamera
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
