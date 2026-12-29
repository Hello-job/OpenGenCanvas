import { useRef, type KeyboardEvent, type PointerEvent } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { DirectorSceneObject } from '@/types/director'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useDirectorDeskSessionStore } from '../../store/director-session'

import { getDirectorAspectRatioValue } from '../../utils/aspect-ratio'
import { resizeDirectorFrame } from '../../utils/camera-framing'

type Handle = 'move' | 'nw' | 'ne' | 'sw' | 'se'
type Drag = {
  rect: DOMRect
  bounds: DOMRect
  x: number
  y: number
  handle: Handle
}
const corners = {
  nw: '-top-1 -left-1 cursor-nwse-resize border-t-2 border-l-2',
  ne: '-top-1 -right-1 cursor-nesw-resize border-t-2 border-r-2',
  sw: '-bottom-1 -left-1 cursor-nesw-resize border-b-2 border-l-2',
  se: '-bottom-1 -right-1 cursor-nwse-resize border-b-2 border-r-2',
} as const

export function DirectorAspectRatioFrame({ camera }: { camera: DirectorSceneObject }) {
  const copy = canvasMessages.directorDesk.camera
  const ref = useRef<HTMLDivElement>(null)
  const drag = useRef<Drag | null>(null)
  function measure(handle: Handle, x: number, y: number): Drag {
    const frame = ref.current!
    return {
      rect: frame.getBoundingClientRect(),
      bounds: frame.parentElement!.getBoundingClientRect(),
      handle,
      x,
      y,
    }
  }
  function apply(start: Drag, dx: number, dy: number) {
    const { rect, bounds, handle } = start
    const desk = useDirectorDeskSessionStore.getState()
    const aspect = getDirectorAspectRatioValue(desk.project?.aspectRatio ?? 'auto')
    let frame = {
      x: rect.left - bounds.left,
      y: rect.top - bounds.top,
      width: rect.width,
      height: rect.height,
    }
    if (handle === 'move') {
      frame.x = Math.min(Math.max(0, frame.x + dx), bounds.width - frame.width)
      frame.y = Math.min(Math.max(0, frame.y + dy), bounds.height - frame.height)
    } else {
      frame = resizeDirectorFrame(frame, bounds, handle, dx, dy, aspect)
    }
    desk.previewCameraEdit(camera.id, {
      framing: {
        centerX: (frame.x + frame.width / 2) / bounds.width,
        centerY: (frame.y + frame.height / 2) / bounds.height,
        scale: Math.min(1, Math.max(frame.width / bounds.width, frame.height / bounds.height)),
        aspect:
          handle !== 'move' && aspect === null
            ? frame.width / frame.height
            : camera.framing?.aspect,
      },
    })
  }
  const controls = (handle: Handle) => ({
    onPointerDown: (e: PointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || !e.isPrimary) return
      drag.current = measure(handle, e.clientX, e.clientY)
      e.currentTarget.setPointerCapture(e.pointerId)
    },
    onPointerMove: (e: PointerEvent<HTMLButtonElement>) => {
      if (drag.current && e.currentTarget.hasPointerCapture(e.pointerId))
        apply(drag.current, e.clientX - drag.current.x, e.clientY - drag.current.y)
    },
    onLostPointerCapture: () => {
      drag.current = null
    },
    onKeyDown: (e: KeyboardEvent<HTMLButtonElement>) => {
      const steps: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      }
      const step = steps[e.key]
      if (step) {
        e.preventDefault()
        apply(measure(handle, 0, 0), step[0], step[1])
      }
    },
  })
  return (
    <div
      ref={ref}
      data-director-aspect-frame="true"
      className="pointer-events-none absolute z-10 border border-white/20 shadow-[0_0_0_200vmax_rgba(0,0,0,.60)]"
      style={{
        left: 'var(--frame-left)',
        top: 'var(--frame-top)',
        width: 'var(--frame-width)',
        height: 'var(--frame-height)',
      }}
    >
      <Button
        size="sm"
        variant="ghost"
        {...controls('move')}
        title={copy.moveFrame}
        aria-label={copy.moveFrame}
        className="pointer-events-auto absolute top-1/2 left-0 h-10 w-6 -translate-y-1/2 cursor-grab touch-none p-0 text-muted-foreground hover:text-contrast active:cursor-grabbing"
      >
        <span aria-hidden="true" className="h-5 w-1 rounded-full bg-current" />
      </Button>
      {(Object.entries(corners) as [Exclude<Handle, 'move'>, string][]).map(([corner, style]) => (
        <Button
          key={corner}
          size="icon"
          variant="ghost"
          {...controls(corner)}
          aria-label={copy[`corner_${corner}`]}
          className={`pointer-events-auto absolute size-6 touch-none rounded-none border-white/65 bg-transparent p-0 hover:border-white ${style}`}
        />
      ))}
    </div>
  )
}
