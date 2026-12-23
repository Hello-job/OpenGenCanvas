import { DirectorLabel } from '@/pages/canvas/director/components/label'
import { TransformControls, type TransformControlsProps } from '@react-three/drei'
import { useRef } from 'react'
import type { Group } from 'three'

import type { DirectorSceneObject } from '@/types/director'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { getDirectorCharacterCrowdPivot } from '@/pages/canvas/director/utils/character-crowd'

type DirectorCharacterCrowdProps = {
  crowdId: string
  objects: DirectorSceneObject[]
}

export function DirectorCharacterCrowdTransform({ crowdId, objects }: DirectorCharacterCrowdProps) {
  const pivotRef = useRef<Group>(null!)
  const transformObject = pivotRef as unknown as TransformControlsProps['object']
  const moveCharacterCrowd = useDirectorDeskSessionStore((state) => state.moveCharacterCrowd)
  const pivot = getDirectorCharacterCrowdPivot(objects)

  if (!pivot) return null
  const groundY = Math.min(...objects.map((object) => object.position[1]))

  const commitPosition = () => {
    const target = pivotRef.current
    if (!target) return
    moveCharacterCrowd(crowdId, [target.position.x, target.position.y, target.position.z])
  }

  return (
    <>
      <group position={[pivot[0], groundY + 0.025, pivot[2]]}>
        <mesh rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.34, 0.44, 32]} />
          <meshBasicMaterial color="#22d3ee" depthWrite={false} opacity={0.9} transparent />
        </mesh>
        <DirectorLabel position={[0, 0.08, 0]} center>
          <span className="pointer-events-none rounded-full border border-cyan-300/55 bg-cyan-400/20 px-2 py-1 text-sm font-medium whitespace-nowrap text-white/70 shadow-panel backdrop-blur-sm">
            整体移动
          </span>
        </DirectorLabel>
      </group>
      <group ref={pivotRef} position={pivot} />
      <TransformControls
        mode="translate"
        object={transformObject}
        onObjectChange={commitPosition}
      />
    </>
  )
}
