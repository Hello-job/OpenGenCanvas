'use client'
// beui.dev/components/motion/range-slider
// Adaptive layout adapted from Watermelon; MIT notice: docs/licenses/watermelon-MIT.txt.

import { motion, useMotionValue, useReducedMotion, useSpring, useTransform } from 'motion/react'
import { type ReactNode, useEffect, useLayoutEffect, useState } from 'react'

import { SPRING_GLIDE } from '@opengencanvas/ui/lib/beui/ease'
import { type SliderOptions, useSlider } from '@/hooks/beui/use-slider'
import { TOUCH_GESTURE_CLASS } from '@opengencanvas/ui/lib/beui/touch'
import { cn } from '@opengencanvas/ui/lib/utils'

// Bouncy grab feedback for the thumb scale only.
const SPRING_BOUNCY = { type: 'spring', stiffness: 500, damping: 14, mass: 0.7 } as const

export interface RangeSliderProps extends SliderOptions {
  /** Render a tick dot at each step. */
  showTicks?: boolean
  variant?: 'default' | 'pill' | 'adaptive' | 'dot'
  className?: string
  tickClassName?: string
  fillClassName?: string
  fillContent?: ReactNode
  thumbClassName?: string
}

export function RangeSlider({
  showTicks = true,
  variant = 'default',
  className,
  tickClassName,
  fillClassName,
  fillContent,
  thumbClassName,
  ...options
}: RangeSliderProps) {
  const pill = variant === 'pill'
  const adaptive = variant === 'adaptive'
  const dot = variant === 'dot'
  const rounded = pill || adaptive || dot
  const handleSize = adaptive ? 36 : dot ? 28 : 32
  const reduce = useReducedMotion()
  const { percent, dragging, min, max, step, trackProps, sliderProps } = useSlider(options)
  const [trackWidth, setTrackWidth] = useState(292)
  useLayoutEffect(() => {
    const track = trackProps.ref.current
    if (!track) return
    const measure = () => {
      const width = track.getBoundingClientRect().width
      if (width > 0) setTrackWidth(width)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(track)
    return () => observer.disconnect()
  }, [trackProps.ref])

  // Spring-smoothed position drives both the thumb and the fill.
  const target = useMotionValue(percent)
  useEffect(() => {
    target.set(percent)
  }, [percent, target])
  const smooth = useSpring(target, SPRING_GLIDE)
  const pos = reduce ? target : smooth
  const thumbX = useTransform(pos, (p) =>
    rounded
      ? (Math.max(0, trackWidth - handleSize) * p) / 100
      : 8 + (Math.max(0, trackWidth - 20) * p) / 100,
  )
  const pillFill = useTransform(pos, (p) => `${16 + (Math.max(0, trackWidth - 32) * p) / 100}px`)
  const adaptiveFill = useTransform(
    pos,
    (p) => `${36 + (Math.max(0, trackWidth - 36) * p) / 100}px`,
  )
  // Match InlineSlider: the 4px handle starts 8px inside the track, and
  // the rounded fill extends 8px past its left edge. Translate a full-size
  // fill inside the 2px inset clip so its corner never stretches.
  const fillX = useTransform(pos, (p) => {
    // A dot scales around its centre. Slide the full surface without resizing its contents.
    if (dot) return `${(Math.max(0, trackWidth - handleSize) * (p - 100)) / 100}px`
    return p >= 100 ? '0%' : `calc(${p - 100}% + ${14 - 0.16 * p}px)`
  })

  // Floor rather than round, so a range the step does not divide (0 to 10 by 4)
  // stops its dots at the last whole step instead of drawing one past max.
  // toFixed comes first because 0.3/0.1 is 2.9999999999999996, which would
  // floor to 2 and drop the last dot.
  const steps = Math.floor(Number(((max - min) / step).toFixed(6)))
  const ticks =
    showTicks && steps > 0 && steps <= 50
      ? Array.from({ length: steps + 1 }, (_, i) => Number((min + i * step).toFixed(6)))
      : []

  return (
    <div
      {...trackProps}
      data-slot="range-slider"
      className={cn(
        'relative flex h-10 w-full touch-none items-center overflow-hidden rounded-lg bg-muted',
        TOUCH_GESTURE_CLASS,
        options.disabled ? 'pointer-events-none opacity-50' : 'cursor-grab active:cursor-grabbing',
        className,
        rounded && 'rounded-full',
        adaptive && 'h-9',
      )}
    >
      <div
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute inset-x-[2px] inset-y-0 overflow-hidden rounded-lg',
          rounded && 'rounded-full',
          (adaptive || dot) && 'inset-x-0',
        )}
      >
        <motion.div
          data-slot="range-slider-fill"
          className={cn(
            'absolute inset-0 rounded-lg bg-foreground/15',
            rounded && 'rounded-full bg-foreground/25',
            fillClassName,
          )}
          style={adaptive ? { width: adaptiveFill } : pill ? { width: pillFill } : { x: fillX }}
        >
          {fillContent}
        </motion.div>
      </div>

      {/* Tick centres follow the same inset path as the handle centre. */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-[10px] inset-y-0',
          pill && 'inset-x-4',
          adaptive && 'inset-x-[18px]',
          dot && 'inset-x-3.5',
          tickClassName,
        )}
      >
        {ticks.map((t) => {
          const tp = ((t - min) / (max - min)) * 100
          return (
            <span
              key={t}
              className={cn(
                'absolute top-1/2 size-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-foreground/25',
                adaptive && 'bg-white/40',
              )}
              style={{ left: `${tp}%` }}
            />
          )
        })}
      </div>

      {/* Keep the handle inside the rounded progress fill at both ends. */}
      <motion.div
        {...sliderProps}
        data-slot="range-slider-thumb"
        animate={reduce || rounded ? undefined : { scaleY: dragging ? 1.35 : 1 }}
        transition={SPRING_BOUNCY}
        className={cn(
          'absolute top-1/2 left-0 h-8 w-1 rounded-full bg-foreground ring-foreground/30 ring-inset outline-none focus-visible:ring-4',
          pill && 'size-8',
          (adaptive || dot) &&
            'group flex items-center justify-center bg-transparent focus-visible:ring-0',
          adaptive && 'size-9',
          dot && 'size-7',
          !adaptive && !dot && thumbClassName,
        )}
        style={{ x: thumbX, y: '-50%' }}
      >
        {adaptive || dot ? (
          <span
            data-slot="range-slider-handle"
            className={cn(
              'pointer-events-none block size-7 rounded-full bg-white ring-foreground/30 group-focus-visible:ring-2',
              adaptive && 'shadow-[inset_0_2px_4px_#0000000f,0_1px_4px_#0000001a]',
              thumbClassName,
            )}
          />
        ) : null}
      </motion.div>
    </div>
  )
}
