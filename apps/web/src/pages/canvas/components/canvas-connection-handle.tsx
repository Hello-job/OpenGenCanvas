// Magnetic motion adapted from Beui (MIT): https://beui.dev/r/button-magnetic.json.
// Keep React Flow's anchor and hit area fixed; only the visual follows the pointer.
import { Handle, Position } from '@xyflow/react'
import { Plus } from 'lucide-react'
import { motion, useMotionValue, useReducedMotion, useSpring } from 'motion/react'
import { useEffect, useRef, type ComponentProps, type PointerEvent } from 'react'
import { useHoverCapable } from '@opengencanvas/ui/hooks/beui/use-hover-capable'
import { SPRING_MOUSE } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

const spring = { ...SPRING_MOUSE, damping: 11 }

export function CanvasConnectionHandle({
  className,
  position,
  isConnectable,
  onPointerDown,
  ...props
}: ComponentProps<typeof Handle>) {
  const region = useRef<HTMLSpanElement>(null)
  const reduce = useReducedMotion()
  const canHover = useHoverCapable()
  const enabled = isConnectable && canHover && !reduce
  const x = useMotionValue(0)
  const y = useMotionValue(0)
  const sx = useSpring(x, spring)
  const sy = useSpring(y, spring)
  const left = position === Position.Left

  useEffect(() => {
    if (!enabled) {
      x.set(0)
      y.set(0)
    }
  }, [enabled, x, y])

  const reset = () => {
    x.set(0)
    y.set(0)
  }
  const move = (event: PointerEvent<HTMLDivElement>) => {
    if (!enabled || event.pointerType !== 'mouse' || event.buttons || !region.current) return
    const rect = region.current.getBoundingClientRect()
    if (!rect.width || !rect.height) return
    // Normalize screen coordinates to the fixed region so canvas zoom does not amplify motion.
    const nx = Math.max(-0.5, Math.min(0.5, (event.clientX - rect.left) / rect.width - 0.5))
    const ny = Math.max(-0.5, Math.min(0.5, (event.clientY - rect.top) / rect.height - 0.5))
    x.set(nx * region.current.offsetWidth * 0.5)
    y.set(ny * region.current.offsetHeight * 0.5)
  }

  return (
    <Handle
      {...props}
      position={position}
      isConnectable={isConnectable}
      isConnectableStart={isConnectable}
      isConnectableEnd={isConnectable}
      className={cn(
        "group/handle border-0 bg-transparent outline-none after:absolute after:top-1/2 after:h-20 after:w-16 after:-translate-y-1/2 after:content-['']",
        left ? 'after:right-1/2' : 'after:left-1/2',
        !isConnectable && 'pointer-events-none',
        className,
      )}
      onPointerMove={move}
      onPointerLeave={reset}
      onPointerCancel={reset}
      onFocus={reset}
      onBlur={reset}
      onPointerDown={(event) => {
        reset()
        onPointerDown?.(event)
      }}
    >
      {/* The pseudo-element extends the Handle hit area without changing edge geometry. */}
      <span
        ref={region}
        className={cn(
          'pointer-events-none absolute top-1/2 flex h-20 w-16 -translate-y-1/2 items-center justify-center',
          left ? 'right-1/2' : 'left-1/2',
        )}
      >
        <motion.span
          aria-hidden="true"
          className="flex size-6 items-center justify-center rounded-full border border-border-strong bg-surface-dim text-soft group-focus-visible/handle:ring-1 group-focus-visible/handle:ring-selection group-focus-visible/handle:ring-offset-2 group-focus-visible/handle:ring-offset-background"
          style={{ x: enabled ? sx : 0, y: enabled ? sy : 0 }}
        >
          <Plus className="size-3.5" />
        </motion.span>
      </span>
    </Handle>
  )
}
