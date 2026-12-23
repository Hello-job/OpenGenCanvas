import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useRef } from 'react'
import type { Group } from 'three'

import type { DirectorCameraPath } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { getDirectorCameraLookAtPosition } from '@/pages/canvas/director/utils/camera-look-at'
import {
  DIRECTOR_PATH_HANDLE_USER_DATA,
  isFrontmostDirectorPathHandle,
} from '@/pages/canvas/director/utils/path-pointer'

export function DirectorCameraLookAtHandle({ path }: { path: DirectorCameraPath }) {
  const selectedHandle = useDirectorDeskSessionStore((state) => state.selectedCameraPathHandle)
  const selectHandle = useDirectorDeskSessionStore((state) => state.selectCameraPathHandle)
  const updatePath = useDirectorDeskSessionStore((state) => state.updateCameraPath)
  const groupRef = useRef<Group>(null!)

  if (path.lookAtTargetId) return null
  const selected = selectedHandle === 'look-at'

  const commitPosition = () => {
    const target = groupRef.current
    if (!target) return
    updatePath(path.id, {
      lookAtPosition: [target.position.x, target.position.y, target.position.z],
    })
  }

  return (
    <>
      <group
        ref={groupRef}
        position={getDirectorCameraLookAtPosition(path)}
        onPointerDown={(event) => {
          if (!isFrontmostDirectorPathHandle(event)) return
          event.stopPropagation()
          selectHandle(path.id, 'look-at')
        }}
      >
        <mesh renderOrder={23} userData={DIRECTOR_PATH_HANDLE_USER_DATA}>
          <sphereGeometry args={[selected ? 0.18 : 0.14, 20, 14]} />
          <meshBasicMaterial
            color={selected ? '#ffffff' : '#f472b6'}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
        <DirectorLabel position={[0, 0.34, 0]} center>
          <span className="pointer-events-none rounded bg-black/75 px-2 py-0.5 text-sm whitespace-nowrap text-pink-100">
            注视点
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
