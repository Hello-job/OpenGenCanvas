import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import type { ThreeEvent } from '@react-three/fiber'
import { useRef } from 'react'
import type { Group } from 'three'

import type { DirectorCharacterRoutePoint, DirectorTransformMode } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DIRECTOR_PATH_HANDLE_USER_DATA,
  isFrontmostDirectorPathHandle,
} from '@/pages/canvas/director/utils/path-pointer'

type DirectorRoutePointHandleProps = {
  active: boolean
  characterId: string
  index: number
  point: DirectorCharacterRoutePoint
  selected: boolean
  transformMode: DirectorTransformMode
}

export function DirectorRoutePointHandle({
  active,
  characterId,
  index,
  point,
  selected,
  transformMode,
}: DirectorRoutePointHandleProps) {
  const groupRef = useRef<Group>(null!)
  const transformObject = groupRef as unknown as TransformControlsProps['object']
  const selectCharacterPath = useDirectorDeskSessionStore((state) => state.selectCharacterPath)
  const selectRoutePoint = useDirectorDeskSessionStore((state) => state.selectRoutePoint)
  const updateCharacterRoutePoint = useDirectorDeskSessionStore(
    (state) => state.updateCharacterRoutePoint,
  )

  const selectPoint = (event: ThreeEvent<MouseEvent>) => {
    if (!isFrontmostDirectorPathHandle(event)) return
    event.stopPropagation()
    selectCharacterPath(characterId)
    selectRoutePoint(point.id)
  }

  const commitTransform = () => {
    const group = groupRef.current
    if (!group) return
    updateCharacterRoutePoint(characterId, point.id, {
      position: [group.position.x, group.position.y, group.position.z],
      rotation: [group.rotation.x, group.rotation.y, group.rotation.z],
    })
  }

  const handle = (
    <group ref={groupRef} position={point.position} rotation={point.rotation} onClick={selectPoint}>
      <mesh onClick={selectPoint} renderOrder={21} userData={DIRECTOR_PATH_HANDLE_USER_DATA}>
        <sphereGeometry args={[selected ? 0.18 : 0.13, 20, 14]} />
        <meshBasicMaterial
          color={active ? '#ffffff' : selected ? '#bbf7d0' : '#4ade80'}
          depthTest={false}
          depthWrite={false}
        />
      </mesh>
      <DirectorLabel position={[0, 0.38, 0]} center>
        <span className="pointer-events-none rounded-full bg-black/75 px-2 py-0.5 text-sm font-semibold text-white">
          {index + 1}
        </span>
      </DirectorLabel>
    </group>
  )

  return (
    <>
      {handle}
      {selected ? (
        <TransformControls
          mode={transformMode === 'scale' ? 'translate' : transformMode}
          object={transformObject}
          onObjectChange={commitTransform}
        />
      ) : null}
    </>
  )
}
