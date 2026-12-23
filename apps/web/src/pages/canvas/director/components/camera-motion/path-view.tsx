import { Line } from '@react-three/drei'
import { useMemo } from 'react'

import type { DirectorCameraPath } from '@/types/director'
import { DirectorCameraLookAtHandle } from '@/pages/canvas/director/components/camera-motion/look-at-handle'
import { DirectorCameraPathPivotHandle } from '@/pages/canvas/director/components/camera-motion/path-pivot-handle'
import { DirectorCameraPathPointHandle } from '@/pages/canvas/director/components/camera-motion/path-point-handle'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { createDirectorCameraPathEvaluator } from '@/pages/canvas/director/utils/camera-motion-path'

type DirectorCameraPathViewProps = {
  path: DirectorCameraPath
  handles?: boolean
}

export function DirectorCameraPathView({ path, handles = true }: DirectorCameraPathViewProps) {
  const selectCameraPath = useDirectorDeskSessionStore((state) => state.selectCameraPath)
  const evaluator = useMemo(() => createDirectorCameraPathEvaluator(path), [path])
  return (
    <group>
      <Line
        color="#f472b6"
        lineWidth={2.5}
        opacity={0.95}
        points={evaluator.polyline}
        transparent
        onPointerDown={(event) => {
          event.stopPropagation()
          selectCameraPath(path.id)
        }}
      />
      {handles &&
        path.points.map((point) => (
          <DirectorCameraPathPointHandle key={point.id} path={path} pointId={point.id} />
        ))}
      {handles && <DirectorCameraPathPivotHandle path={path} />}
      {handles && <DirectorCameraLookAtHandle path={path} />}
    </group>
  )
}
