import { rendererCursor } from '@/pages/canvas/director/rendering/renderer'
import { Line } from '@react-three/drei'
import { useThree } from '@react-three/fiber'
import type { ThreeEvent } from '@react-three/fiber'
import { useEffect, useRef, useState } from 'react'

import type { DirectorVector3 } from '@/types/director'

const SINGLE_CLICK_DELAY_MS = 250

type PendingDrawPoint = {
  added: boolean
  point: DirectorVector3
  timeoutId: ReturnType<typeof setTimeout>
}

type DirectorPathDrawSurfaceProps = {
  color: string
  height: number
  points: DirectorVector3[]
  onAddPoint: (point: DirectorVector3) => boolean
  onCancel: () => void
  onFinish: () => void
  onHeightChange?: (height: number) => void
  onRemoveLastPoint: () => void
}

function getLocalDrawPoint(
  event: Pick<ThreeEvent<PointerEvent>, 'object' | 'point'>,
  height: number,
): DirectorVector3 {
  const point = event.point.clone()
  event.object.parent?.worldToLocal(point)
  return [point.x, height, point.z]
}

export function DirectorPathDrawSurface({
  color,
  height,
  points,
  onAddPoint,
  onCancel,
  onFinish,
  onHeightChange,
  onRemoveLastPoint,
}: DirectorPathDrawSurfaceProps) {
  const gl = useThree((state) => state.gl)
  const [hoverPoint, setHoverPoint] = useState<DirectorVector3 | null>(null)
  const pendingDrawPointRef = useRef<PendingDrawPoint | null>(null)

  useEffect(() => {
    const canvas = gl.domElement
    const previousCursor = canvas.style.cursor
    rendererCursor(gl, 'crosshair')
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onCancel()
    }
    const onWheel = (event: WheelEvent) => {
      if (!event.altKey || !onHeightChange) return
      event.preventDefault()
      onHeightChange(height - event.deltaY * 0.005)
    }
    window.addEventListener('keydown', onKeyDown)
    canvas.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      const pending = pendingDrawPointRef.current
      if (pending) clearTimeout(pending.timeoutId)
      pendingDrawPointRef.current = null
      rendererCursor(gl, previousCursor)
      window.removeEventListener('keydown', onKeyDown)
      canvas.removeEventListener('wheel', onWheel)
    }
  }, [gl, height, onCancel, onHeightChange])

  const discardPendingDrawPoint = () => {
    const pending = pendingDrawPointRef.current
    if (!pending) return
    clearTimeout(pending.timeoutId)
    if (pending.added) onRemoveLastPoint()
    pendingDrawPointRef.current = null
  }

  const scheduleDrawPoint = (point: DirectorVector3) => {
    const previousPending = pendingDrawPointRef.current
    if (previousPending && !previousPending.added) {
      clearTimeout(previousPending.timeoutId)
      previousPending.added = onAddPoint(previousPending.point)
    }

    const pending: PendingDrawPoint = {
      added: false,
      point,
      timeoutId: setTimeout(() => {
        pending.added = onAddPoint(pending.point)
      }, SINGLE_CLICK_DELAY_MS),
    }
    pendingDrawPointRef.current = pending
  }

  const previewPoints = hoverPoint ? [...points, hoverPoint] : points

  return (
    <group>
      <mesh
        position={[0, height, 0]}
        rotation={[-Math.PI / 2, 0, 0]}
        onDoubleClick={(event) => {
          event.stopPropagation()
          discardPendingDrawPoint()
          onFinish()
        }}
        onPointerMove={(event) => {
          event.stopPropagation()
          setHoverPoint(getLocalDrawPoint(event, height))
        }}
        onClick={(event) => {
          event.stopPropagation()
          const nativeEvent = event.nativeEvent
          if (
            nativeEvent.button !== 0 ||
            nativeEvent.altKey ||
            nativeEvent.ctrlKey ||
            nativeEvent.metaKey ||
            nativeEvent.shiftKey ||
            event.delta > 2
          ) {
            return
          }
          if (nativeEvent.detail > 1) {
            discardPendingDrawPoint()
            return
          }
          scheduleDrawPoint(getLocalDrawPoint(event, height))
        }}
      >
        <planeGeometry args={[500, 500]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {previewPoints.length >= 2 ? (
        <Line
          color={color}
          depthTest={false}
          depthWrite={false}
          lineWidth={2.5}
          points={previewPoints}
          renderOrder={20}
        />
      ) : null}
      {points.map((point, index) => (
        <mesh key={`${point.join('-')}-${index}`} position={point} renderOrder={21}>
          <sphereGeometry args={[0.12, 16, 12]} />
          <meshBasicMaterial color={color} depthTest={false} />
        </mesh>
      ))}
    </group>
  )
}
