import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useMemo, useRef } from 'react'
import type { Group } from 'three'

import type { DirectorCameraPath } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { getDirectorPathCenter } from '@/pages/canvas/director/utils/path-center'
import {
  DIRECTOR_PATH_HANDLE_USER_DATA,
  isFrontmostDirectorPathHandle,
} from '@/pages/canvas/director/utils/path-pointer'

export function DirectorCameraPathPivotHandle({ path }: { path: DirectorCameraPath }) {
  const selectedHandle = useDirectorDeskSessionStore((state) => state.selectedCameraPathHandle)
  const selectHandle = useDirectorDeskSessionStore((state) => state.selectCameraPathHandle)
  const movePath = useDirectorDeskSessionStore((state) => state.moveCameraPath)
  const groupRef = useRef<Group>(null!)
  const center = useMemo(
    () => getDirectorPathCenter(path.points.map((point) => point.position)),
    [path.points],
  )
  const selected = selectedHandle === 'pivot'

  const commitPosition = () => {
    const target = groupRef.current
    if (!target) return
    movePath(path.id, [target.position.x, target.position.y, target.position.z])
  }

  return (
    <>
      <group
        ref={groupRef}
        position={center}
        onPointerDown={(event) => {
          if (!isFrontmostDirectorPathHandle(event)) return
          event.stopPropagation()
          selectHandle(path.id, 'pivot')
        }}
      >
        <mesh renderOrder={22} userData={DIRECTOR_PATH_HANDLE_USER_DATA}>
          <octahedronGeometry args={[selected ? 0.18 : 0.14, 0]} />
          <meshBasicMaterial
            color={selected ? '#ffffff' : '#22d3ee'}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
        <DirectorLabel position={[0, 0.34, 0]} center>
          <span className="pointer-events-none rounded bg-black/75 px-2 py-0.5 text-sm whitespace-nowrap text-white/70">
            路径中心
          </span>
        </DirectorLabel>
      </group>
      {selected ? (
        <TransformControls
          mode="translate"
          object={groupRef as unknown as TransformControlsProps['object']}
          onObjectChange={commitPosition}
        />
      ) : null}
    </>
  )
}
