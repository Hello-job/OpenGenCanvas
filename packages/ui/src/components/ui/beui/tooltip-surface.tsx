'use client'

import { motion, useReducedMotion } from 'motion/react'
import type { ComponentProps, ReactNode, Ref } from 'react'
import { EASE_OUT } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

/** Presentation only: the unanimated parent owns measurement and positioning. */
export function TooltipSurface({
  children,
  side: _side = 'top',
  className,
  ref,
  ready = true,
  style,
  ...props
}: Omit<ComponentProps<typeof motion.span>, 'children'> & {
  children?: ReactNode
  /** Start the entrance only after the positioning layer has been measured. */
  ready?: boolean
  side?: 'top' | 'right' | 'bottom' | 'left'
  ref?: Ref<HTMLSpanElement>
}) {
  const reduce = useReducedMotion()
  const closed = { opacity: 0, scale: reduce ? 1 : 0.94 }
  return (
    <motion.span
      ref={ref}
      role="tooltip"
      initial={closed}
      animate={{
        ...(ready ? { opacity: 1, scale: 1 } : closed),
        transition: { duration: reduce ? 0 : 0.125, ease: EASE_OUT },
      }}
      exit={{ ...closed, transition: { duration: reduce ? 0 : 0.09, ease: EASE_OUT } }}
      style={{ transformOrigin: 'var(--tooltip-origin, center)', ...style }}
      className={cn(
        'block rounded-lg border border-border bg-popover px-2.5 py-1 text-sm font-normal whitespace-nowrap text-popover-foreground shadow-dropdown',
        className,
      )}
      {...props}
    >
      {children}
    </motion.span>
  )
}
