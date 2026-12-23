import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useRef } from 'react'
import type { Group } from 'three'

import type { DirectorCameraPath } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DIRECTOR_PATH_HANDLE_USER_DATA,
  isFrontmostDirectorPathHandle,
} from '@/pages/canvas/director/utils/path-pointer'

export function DirectorCameraPathPointHandle({
  path,
  pointId,
}: {
  path: DirectorCameraPath
  pointId: string
}) {
  const point = path.points.find((candidate) => candidate.id === pointId)
  const selectedPointId = useDirectorDeskSessionStore((state) => state.selectedCameraPathPointId)
  const selectCameraPath = useDirectorDeskSessionStore((state) => state.selectCameraPath)
  const updateCameraPathPoint = useDirectorDeskSessionStore((state) => state.updateCameraPathPoint)
  const transformMode = useDirectorDeskSessionStore((state) => state.transformMode)
  const groupRef = useRef<Group>(null!)
  if (!point) return null
  const selected = selectedPointId === point.id

  const commitPosition = () => {
    const target = groupRef.current
    if (!target) return
    updateCameraPathPoint(path.id, point.id, {
      position: [target.position.x, target.position.y, target.position.z],
    })
  }

  return (
    <>
      <group
        ref={groupRef}
        position={point.position}
        onPointerDown={(event) => {
          if (!isFrontmostDirectorPathHandle(event)) return
          event.stopPropagation()
          selectCameraPath(path.id, point.id)
        }}
      >
        <mesh renderOrder={21} userData={DIRECTOR_PATH_HANDLE_USER_DATA}>
          <sphereGeometry args={[selected ? 0.15 : 0.11, 18, 14]} />
          <meshBasicMaterial
            color={selected ? '#ffffff' : '#f472b6'}
            depthTest={false}
            depthWrite={false}
          />
        </mesh>
      </group>
      {selected ? (
        <TransformControls
          mode={transformMode}
          object={groupRef as unknown as TransformControlsProps['object']}
          onObjectChange={commitPosition}
        />
      ) : null}
    </>
  )
}
