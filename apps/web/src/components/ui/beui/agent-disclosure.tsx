// Adapted from beui.dev registry (MIT). See docs/ui-components.md.
'use client'

import { ChevronDown } from 'lucide-react'
import { Button, type ButtonProps } from '@opengencanvas/ui/components/ui/beui/button/base'
import { motion, type HTMLMotionProps, useReducedMotion } from 'motion/react'
import type { CSSProperties } from 'react'
import { EASE_OUT } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

export interface AgentDisclosureProps extends Omit<HTMLMotionProps<'div'>, 'animate' | 'initial'> {
  open: boolean
  openHeight?: CSSProperties['height']
}

/** Shared transform-only reveal for collapsible agent content. */
export function AgentDisclosure({
  open,
  openHeight = 'auto',
  className,
  style,
  transition,
  ...props
}: AgentDisclosureProps) {
  const reduce = useReducedMotion() ?? false

  return (
    <motion.div
      {...props}
      aria-hidden={!open}
      inert={!open}
      initial={false}
      animate={
        reduce
          ? { opacity: open ? 1 : 0 }
          : {
              opacity: open ? 1 : 0,
              clipPath: open ? 'inset(0 0 0% 0)' : 'inset(0 0 100% 0)',
              y: open ? 0 : -4,
            }
      }
      transition={
        transition ?? {
          duration: reduce ? 0 : open ? 0.22 : 0.14,
          ease: EASE_OUT,
        }
      }
      className={cn('overflow-hidden', className)}
      style={{
        ...style,
        height: open ? openHeight : 0,
        pointerEvents: open ? undefined : 'none',
        transformOrigin: 'top',
      }}
    />
  )
}

/** One visual/keyboard convention for Agent activity disclosures. */
export function AgentDisclosureTrigger({
  open,
  revealChevronOnHover = false,
  children,
  className,
  ...props
}: ButtonProps & { open: boolean; revealChevronOnHover?: boolean }) {
  return (
    <Button
      {...props}
      variant="ghost"
      size="sm"
      pressScale={1}
      aria-expanded={open}
      className={cn(
        'group/disclosure h-auto min-h-8 w-fit max-w-full justify-start gap-2 rounded-none border-0 bg-transparent px-1.5 py-1 text-left text-sm text-soft hover:bg-transparent hover:text-foreground focus-visible:text-foreground focus-visible:underline focus-visible:underline-offset-4 focus-visible:outline-none',
        className,
      )}
    >
      {children}
      <ChevronDown
        aria-hidden="true"
        data-slot="disclosure-chevron"
        className={cn(
          'size-3.5 shrink-0 transition-transform motion-reduce:transition-none',
          revealChevronOnHover &&
            'opacity-0 group-hover/disclosure:opacity-100 group-focus-visible/disclosure:opacity-100 [@media(hover:none)]:opacity-100',
          !open && '-rotate-90',
        )}
      />
    </Button>
  )
}
