import { Line } from '@react-three/drei'
import { useMemo } from 'react'

import type { DirectorSceneObject, DirectorTransformMode } from '@/types/director'
import { DirectorRoutePointHandle } from '@/pages/canvas/director/components/character/route-point-handle'
import { DirectorCharacterRoutePivot } from '@/pages/canvas/director/components/character/character-route-pivot'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  getCharacterRoutePolyline,
  normalizeCharacterMotionPath,
  sampleCharacterRoute,
} from '@/pages/canvas/director/utils/character-route'
import {
  getDirectorCharacterMotionProgress,
  getDirectorCharacterMotionRange,
} from '@/pages/canvas/director/utils/character-motion-timeline'

type DirectorCharacterRouteProps = {
  character: DirectorSceneObject
  duration: number
  handles?: boolean
  transformMode: DirectorTransformMode
}

export function DirectorCharacterRoute({
  character,
  duration,
  transformMode,
  handles = true,
}: DirectorCharacterRouteProps) {
  const selectedRoutePointId = useDirectorDeskSessionStore((state) => state.selectedRoutePointId)
  const motionProgress = useDirectorDeskSessionStore((state) => state.motionProgress)
  const motionPlaying = useDirectorDeskSessionStore((state) => state.motionPlaying)
  const path = useMemo(
    () => normalizeCharacterMotionPath(character.motionPath, character),
    [character],
  )
  const range = useMemo(() => getDirectorCharacterMotionRange(path, duration), [duration, path])
  const points = useMemo(
    () => getCharacterRoutePolyline(path, range.duration, 96),
    [path, range.duration],
  )
  const sample = useMemo(
    () =>
      sampleCharacterRoute(
        path,
        getDirectorCharacterMotionProgress(path, motionProgress * duration, duration),
        range.duration,
      ),
    [duration, motionProgress, path, range.duration],
  )

  if (path.keyframes.length === 0) return null

  return (
    <group>
      {points.length >= 2 ? (
        <Line
          color="#4ade80"
          depthTest={false}
          depthWrite={false}
          lineWidth={2.5}
          opacity={0.9}
          points={points}
          renderOrder={20}
          transparent
        />
      ) : null}
      {handles &&
        path.keyframes.map((point, index) => (
          <DirectorRoutePointHandle
            key={point.id}
            active={index === sample?.activePointIndex && motionPlaying}
            characterId={character.id}
            index={index}
            point={point}
            selected={selectedRoutePointId === point.id}
            transformMode={transformMode}
          />
        ))}
      {handles && <DirectorCharacterRoutePivot characterId={character.id} path={path} />}
      {motionPlaying && sample ? (
        <mesh position={sample.position}>
          <sphereGeometry args={[0.09, 16, 12]} />
          <meshBasicMaterial color="#ffffff" depthTest={false} />
        </mesh>
      ) : null}
    </group>
  )
}
