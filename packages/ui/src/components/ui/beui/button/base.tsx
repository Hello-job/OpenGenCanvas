'use client'
// beui.dev/components/motion/button

import { AnimatePresence, type HTMLMotionProps, motion, useReducedMotion } from 'motion/react'
import { forwardRef, type PointerEvent, type ReactNode, useCallback, useRef, useState } from 'react'
import { EASE_OUT, SPRING_PRESS } from '@openmera/ui/lib/beui/ease'
import { useHoverCapable } from '@openmera/ui/hooks/beui/use-hover-capable'
import { cn } from '@openmera/ui/lib/utils'

export type ButtonVariant =
  | 'primary'
  | 'generate'
  | 'brand'
  | 'secondary'
  | 'ghost'
  | 'outline'
  | 'media'
export type ButtonSize = 'sm' | 'md' | 'lg' | 'icon'

export interface ButtonProps extends Omit<HTMLMotionProps<'button'>, 'children'> {
  variant?: ButtonVariant
  size?: ButtonSize
  pressScale?: number
  /** Spawn a Material-style ripple from the press point. Off by default. */
  ripple?: boolean
  children?: ReactNode
}

export interface ButtonLinkProps extends Omit<HTMLMotionProps<'a'>, 'children'> {
  variant?: ButtonVariant
  size?: ButtonSize
  pressScale?: number
  children?: ReactNode
}

type Ripple = { id: number; x: number; y: number; size: number }

const VARIANT_CLASS: Record<ButtonVariant, string> = {
  primary:
    'bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100',
  generate:
    'bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-tool-fill disabled:text-tool-disabled disabled:opacity-100',
  brand:
    'bg-brand text-brand-foreground hover:bg-brand-hover active:bg-brand-active disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100',
  secondary:
    'border border-line bg-secondary text-secondary-foreground hover:bg-surface-hover active:bg-accent',
  ghost: 'text-muted-foreground hover:text-foreground hover:bg-accent',
  outline:
    'border border-border bg-transparent text-foreground hover:border-border-strong hover:bg-accent',
  media:
    'border border-border bg-card text-card-foreground hover:border-border-strong focus-visible:border-selection',
}

const SIZE_CLASS: Record<ButtonSize, string> = {
  sm: 'h-8 px-3 text-sm gap-1.5 rounded-[var(--radius-control)]',
  md: 'h-10 px-5 text-sm gap-2 rounded-[var(--radius-control)]',
  lg: 'h-12 px-6 text-sm gap-2 rounded-[var(--radius-control)]',
  icon: 'h-8 w-8 rounded-[var(--radius-control)]',
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  {
    variant = 'primary',
    size = 'md',
    pressScale = 0.97,
    ripple = false,
    className,
    children,
    onPointerDown,
    ...rest
  },
  ref,
) {
  const reduce = useReducedMotion()
  const canHover = useHoverCapable()
  const [ripples, setRipples] = useState<Ripple[]>([])
  const nextId = useRef(0)

  const handlePointerDown = useCallback(
    (event: PointerEvent<HTMLButtonElement>) => {
      if (ripple && !reduce) {
        const rect = event.currentTarget.getBoundingClientRect()
        const size = Math.max(rect.width, rect.height) * 2
        const id = nextId.current++
        setRipples((prev) => [
          ...prev,
          {
            id,
            x: event.clientX - rect.left,
            y: event.clientY - rect.top,
            size,
          },
        ])
      }
      onPointerDown?.(event)
    },
    [ripple, reduce, onPointerDown],
  )

  return (
    <motion.button
      ref={ref}
      type="button"
      tabIndex={0}
      whileTap={reduce ? undefined : { scale: pressScale }}
      whileHover={reduce || !canHover ? undefined : { scale: 1 }}
      transition={SPRING_PRESS}
      onPointerDown={handlePointerDown}
      className={cn(
        'inline-flex items-center justify-center text-sm font-normal select-none',
        'transition-colors duration-150 motion-reduce:transition-none',
        'disabled:pointer-events-none disabled:opacity-50',
        ripple && 'relative overflow-hidden',
        VARIANT_CLASS[variant],
        SIZE_CLASS[size],
        variant === 'generate' && 'h-[52px] rounded-2xl font-medium',
        (variant === 'primary' || variant === 'brand') &&
          'rounded-[var(--radius-action)] font-medium',
        className,
      )}
      {...rest}
    >
      {ripple && !reduce ? (
        <span className="pointer-events-none absolute inset-0 overflow-hidden rounded-[inherit]">
          <AnimatePresence>
            {ripples.map((r) => (
              <motion.span
                key={r.id}
                className="absolute rounded-lg bg-current"
                style={{
                  left: r.x,
                  top: r.y,
                  width: r.size,
                  height: r.size,
                  x: '-50%',
                  y: '-50%',
                }}
                initial={{ scale: 0.05, opacity: 0.3 }}
                animate={{ scale: 1, opacity: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 1.6, ease: EASE_OUT }}
                onAnimationComplete={() => setRipples((prev) => prev.filter((x) => x.id !== r.id))}
              />
            ))}
          </AnimatePresence>
        </span>
      ) : null}
      {children}
    </motion.button>
  )
})

export const ButtonLink = forwardRef<HTMLAnchorElement, ButtonLinkProps>(function ButtonLink(
  { variant = 'primary', size = 'md', pressScale = 0.97, className, children, ...rest },
  ref,
) {
  const reduce = useReducedMotion()
  const canHover = useHoverCapable()

  return (
    <motion.a
      ref={ref}
      tabIndex={0}
      whileTap={reduce ? undefined : { scale: pressScale }}
      whileHover={reduce || !canHover ? undefined : { scale: 1 }}
      transition={SPRING_PRESS}
      className={cn(
        'inline-flex items-center justify-center text-sm font-normal select-none',
        'transition-colors duration-150 motion-reduce:transition-none',
        VARIANT_CLASS[variant],
        SIZE_CLASS[size],
        variant === 'generate' && 'h-[52px] rounded-2xl font-medium',
        (variant === 'primary' || variant === 'brand') &&
          'rounded-[var(--radius-action)] font-medium',
        className,
      )}
      {...rest}
    >
      {children}
    </motion.a>
  )
})
