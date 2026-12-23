import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useMemo, useRef } from 'react'
import type { Group } from 'three'

import type { DirectorCharacterMotionPath } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { getDirectorPathCenter } from '@/pages/canvas/director/utils/path-center'
import {
  DIRECTOR_PATH_HANDLE_USER_DATA,
  isFrontmostDirectorPathHandle,
} from '@/pages/canvas/director/utils/path-pointer'

export function DirectorCharacterRoutePivot({
  characterId,
  path,
}: {
  characterId: string
  path: DirectorCharacterMotionPath
}) {
  const selectedRoutePointId = useDirectorDeskSessionStore((state) => state.selectedRoutePointId)
  const selectCharacterPath = useDirectorDeskSessionStore((state) => state.selectCharacterPath)
  const selectRoutePoint = useDirectorDeskSessionStore((state) => state.selectRoutePoint)
  const movePath = useDirectorDeskSessionStore((state) => state.moveCharacterPath)
  const groupRef = useRef<Group>(null!)
  const center = useMemo(
    () => getDirectorPathCenter(path.keyframes.map((point) => point.position)),
    [path.keyframes],
  )
  const selected = selectedRoutePointId === null

  const commitPosition = () => {
    const target = groupRef.current
    if (!target) return
    movePath(characterId, [target.position.x, target.position.y, target.position.z])
  }

  return (
    <>
      <group
        ref={groupRef}
        position={center}
        onPointerDown={(event) => {
          if (!isFrontmostDirectorPathHandle(event)) return
          event.stopPropagation()
          selectCharacterPath(characterId)
          selectRoutePoint(null)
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
