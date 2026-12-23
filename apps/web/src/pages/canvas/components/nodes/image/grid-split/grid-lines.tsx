import type { RefObject } from 'react'
import { moveBoundary } from '@/pages/canvas/editor/image/grid-split/geometry'

export function GridLines({
  axis,
  boundaries,
  onChange,
  stageRef,
  disabled,
}: {
  axis: 'x' | 'y'
  boundaries: number[]
  onChange: (values: number[]) => void
  stageRef: RefObject<HTMLDivElement | null>
  disabled: boolean
}) {
  return boundaries.slice(1, -1).map((position, offset) => {
    const index = offset + 1
    const vertical = axis === 'x'
    return (
      <div
        key={index}
        role="slider"
        tabIndex={disabled ? -1 : 0}
        aria-disabled={disabled}
        aria-label={`${vertical ? '纵向' : '横向'}分割线 ${index}`}
        aria-orientation={vertical ? 'horizontal' : 'vertical'}
        aria-valuemin={Math.round((boundaries[index - 1] + 0.02) * 100)}
        aria-valuemax={Math.round((boundaries[index + 1] - 0.02) * 100)}
        aria-valuenow={Math.round(position * 100)}
        className={`absolute touch-none focus-visible:ring-2 focus-visible:ring-contrast/30 focus-visible:outline-none ${vertical ? 'top-0 h-full w-8 -translate-x-1/2 cursor-ew-resize' : 'left-0 h-8 w-full -translate-y-1/2 cursor-ns-resize'}`}
        style={vertical ? { left: `${position * 100}%` } : { top: `${position * 100}%` }}
        onPointerDown={(event) => {
          if (disabled) return
          event.preventDefault()
          event.stopPropagation()
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={(event) => {
          if (disabled || !event.currentTarget.hasPointerCapture(event.pointerId)) return
          const rect = stageRef.current?.getBoundingClientRect()
          if (!rect) return
          const value = vertical
            ? (event.clientX - rect.left) / rect.width
            : (event.clientY - rect.top) / rect.height
          onChange(moveBoundary(boundaries, index, value))
        }}
        onPointerUp={(event) => {
          if (event.currentTarget.hasPointerCapture(event.pointerId))
            event.currentTarget.releasePointerCapture(event.pointerId)
        }}
        onKeyDown={(event) => {
          const negative = vertical ? 'ArrowLeft' : 'ArrowUp'
          const positive = vertical ? 'ArrowRight' : 'ArrowDown'
          if (disabled || (event.key !== negative && event.key !== positive)) return
          event.preventDefault()
          event.stopPropagation()
          onChange(
            moveBoundary(boundaries, index, position + (event.key === negative ? -0.01 : 0.01)),
          )
        }}
      >
        <span
          style={
            vertical
              ? { width: 'calc(1px * var(--canvas-inverse-zoom, 1))' }
              : { height: 'calc(1px * var(--canvas-inverse-zoom, 1))' }
          }
          className={`pointer-events-none absolute bg-black/30 ${vertical ? 'top-0 left-1/2 h-full' : 'top-1/2 left-0 w-full'}`}
        />
      </div>
    )
  })
}
