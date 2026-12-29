'use client'

import {
  AnimatePresence,
  motion,
  useMotionTemplate,
  useMotionValue,
  useReducedMotion,
  useSpring,
  useTransform,
  useVelocity,
} from 'motion/react'
import { useEffect, useImperativeHandle, type Ref } from 'react'

import { SPRING_GLIDE, SPRING_PANEL, SPRING_PRESS } from '@opengencanvas/ui/lib/beui/ease'
import { type SliderOptions, useSlider } from '@/components/video-editor/hooks/use-slider'
import { TOUCH_GESTURE_CLASS } from '@opengencanvas/ui/lib/beui/touch'
import { cn } from '@opengencanvas/ui/lib/utils'

// Loose enough that the bubble keeps leaning a beat after the pointer stops.
const SPRING_TILT = { stiffness: 260, damping: 22, mass: 0.4 } as const
/** Drag speed (px/s of track percent) that maxes out lean and squash. */
const FULL_TILT = 320

export interface BubbleSliderProps extends SliderOptions {
  /** Formats the value shown in the bubble. */
  format?: (value: number) => string
  /** Compact 32px hit area for toolbars. */
  size?: 'default' | 'sm'
  tone?: 'neutral' | 'contrast'
  fillOrigin?: 'start' | 'center'
  /** 色彩渐变替代普通的已填充轨道。 */
  gradient?: string
  cancelDragRef?: Ref<() => boolean>
  className?: string
}

/**
 * Slider with a value bubble that pops out of the thumb on grab and reacts to
 * how fast you drag: it leans into the direction of travel and squashes along
 * the way, then settles upright when you let go.
 */
export function BubbleSlider({
  format,
  className,
  size = 'default',
  tone = 'neutral',
  fillOrigin = 'start',
  gradient,
  cancelDragRef,
  ...options
}: BubbleSliderProps) {
  const contrast = tone === 'contrast'
  const reduce = useReducedMotion()
  // A bare number needs no valueText — it would only repeat aria-valuenow.
  const { percent, current, dragging, trackProps, sliderProps, cancelDrag } = useSlider({
    ...options,
    formatValueText: options.formatValueText ?? format,
  })
  useImperativeHandle(cancelDragRef, () => cancelDrag, [cancelDrag])
  // The value is already snapped to the step — rounding here would only make
  // the bubble disagree with aria-valuenow on a fractional scale.
  const readout = format ? format(current) : current

  const target = useMotionValue(percent)
  useEffect(() => {
    target.set(percent)
  }, [percent, target])
  const smooth = useSpring(target, SPRING_GLIDE)
  const pos = reduce ? target : smooth
  const left = useMotionTemplate`${pos}%`
  const origin = fillOrigin === 'center' ? 50 : 0
  const fillStart = useTransform(pos, (value) => `${Math.min(value, origin)}%`)
  const fillWidth = useTransform(pos, (value) => `${Math.abs(value - origin)}%`)

  // One spring drives the whole reaction: lean is signed, squash reads its
  // magnitude. Two springs off the same velocity would just run twice.
  const velocity = useVelocity(pos)
  const lean = useSpring(
    useTransform(velocity, [-FULL_TILT, 0, FULL_TILT], [1, 0, -1], {
      clamp: true,
    }),
    SPRING_TILT,
  )
  const tilt = useTransform(lean, (v) => v * 16)
  const squash = useTransform(lean, (v) => 1 + Math.abs(v) * 0.18)
  const stretch = useTransform(lean, (v) => 1 - Math.abs(v) * 0.12)

  return (
    <div
      className={cn(
        // px/pb leave room for the thumb, the bubble and the 48px hit area to
        // overhang the 8px track without escaping the component's own box
        'relative flex h-20 w-full items-end px-5 pb-5',
        size === 'sm' && 'h-8 items-center px-2 pb-0',
        options.disabled ? 'pointer-events-none opacity-50' : undefined,
        className,
      )}
    >
      <div
        {...trackProps}
        data-slot="bubble-slider-track"
        className={cn(
          'relative h-2 w-full touch-none rounded-full',
          contrast ? 'bg-placeholder' : 'bg-muted',
          size === 'sm' && 'h-1',
          TOUCH_GESTURE_CLASS,
          options.disabled ? undefined : 'cursor-grab active:cursor-grabbing',
        )}
        style={{ background: gradient }}
      >
        {!gradient && (
          <motion.div
            aria-hidden="true"
            className={cn(
              'absolute inset-y-0 rounded-full',
              contrast ? 'bg-foreground' : 'bg-foreground/40',
            )}
            style={{ left: fillStart, width: fillWidth }}
          />
        )}

        {/* thumb — overhangs the track by half its width at both ends, which the
            wrapper's padding leaves room for */}
        <motion.div
          className={cn(
            'absolute top-1/2 size-5 rounded-full border-2 border-foreground bg-background',
            size === 'sm' && 'size-3',
          )}
          style={{ left, x: '-50%', y: '-50%' }}
          animate={reduce ? undefined : { scale: dragging ? 1.25 : 1 }}
          transition={SPRING_PRESS}
        />

        {/* bubble — anchored to the thumb, leaning with drag velocity */}
        <motion.div
          aria-hidden="true"
          data-slot="bubble-slider-value"
          className={cn('pointer-events-none absolute bottom-6 z-10', size === 'sm' && 'bottom-4')}
          style={{ left, x: '-50%' }}
        >
          <AnimatePresence>
            {dragging ? (
              <motion.div
                initial={reduce ? { opacity: 0 } : { opacity: 0, scale: 0.4, y: 10 }}
                animate={reduce ? { opacity: 1 } : { opacity: 1, scale: 1, y: 0 }}
                exit={
                  reduce
                    ? { opacity: 0, transition: { duration: 0.12 } }
                    : {
                        opacity: 0,
                        scale: 0.5,
                        y: 8,
                        transition: { duration: 0.12 },
                      }
                }
                transition={reduce ? { duration: 0.12 } : SPRING_PANEL}
                style={
                  reduce
                    ? undefined
                    : {
                        rotate: tilt,
                        scaleX: squash,
                        scaleY: stretch,
                        originY: 1,
                      }
                }
                className={cn(
                  'relative text-sm whitespace-nowrap tabular-nums shadow-dropdown',
                  contrast
                    ? 'rounded-full bg-foreground px-3 py-1 font-semibold text-background'
                    : 'rounded-control border border-border bg-popover px-2.5 py-1 font-medium text-popover-foreground',
                )}
              >
                {readout}
                <span
                  className={cn(
                    'absolute -bottom-1 left-1/2 size-2.5 -translate-x-1/2 rotate-45 rounded-sm',
                    contrast ? 'bg-foreground' : 'bg-popover',
                  )}
                />
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>

        {/* 8px of track is not a touch target — pad the hit area out to 48px */}
        <button
          type="button"
          {...sliderProps}
          className={cn(
            'absolute inset-x-0 -inset-y-5 touch-none rounded-control outline-none focus-visible:ring-2 focus-visible:ring-ring',
            size === 'sm' && '-inset-y-3.5',
            contrast && 'focus-visible:ring-foreground',
          )}
        />
      </div>
    </div>
  )
}
