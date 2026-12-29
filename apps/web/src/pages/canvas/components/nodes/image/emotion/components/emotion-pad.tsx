import { useState, type KeyboardEvent } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { canvasEmotionPresets } from '../utils/presets'
import type { CanvasEmotionPreset, EmotionPadPosition } from '../types'
import { useEmotionPadDrag } from '../hooks/use-emotion-pad-drag'
import { emotionPadPointerPosition } from '../utils/emotion-pad'

export function EmotionPad({
  preset,
  onChange,
  onPreviewChange,
  disabled = false,
}: {
  preset: CanvasEmotionPreset
  onChange: (preset: CanvasEmotionPreset) => void
  onPreviewChange?: (position: EmotionPadPosition | null) => void
  disabled?: boolean
}) {
  const reducedMotion = useReducedMotion()
  const control = useEmotionPadDrag(preset, onChange, onPreviewChange)
  const [hover, setHover] = useState<EmotionPadPosition | null>(null)
  const proximityPosition = control.dragging ? control.position : hover
  const axisOpacity = (distance: number | undefined) =>
    distance === undefined ? 0.45 : 0.45 + Math.max(0, 1 - distance / 2) * 0.4
  const selected = canvasEmotionPresets.findIndex((item) => item.id === preset.id)
  const keyboard = (event: KeyboardEvent<HTMLDivElement>) => {
    if (disabled) return
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key))
      return
    event.preventDefault()
    let column = selected % 5
    let row = Math.floor(selected / 5)
    if (event.key === 'ArrowLeft') column--
    if (event.key === 'ArrowRight') column++
    if (event.key === 'ArrowUp') row--
    if (event.key === 'ArrowDown') row++
    if (event.key === 'Home') {
      column = 0
      row = 0
    }
    if (event.key === 'End') {
      column = 4
      row = 4
    }
    const next = Math.max(0, Math.min(4, row)) * 5 + Math.max(0, Math.min(4, column))
    control.select(canvasEmotionPresets[next])
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('button')
    buttons[next]?.focus()
  }
  return (
    <div
      inert={disabled}
      className="grid grid-cols-[24px_1fr_24px] grid-rows-[24px_1fr_24px] rounded-content text-sm text-soft"
      style={{
        background:
          'linear-gradient(180deg, color-mix(in srgb, var(--color-foreground) 30%, var(--color-panel)), var(--color-surface-hover))',
      }}
    >
      <span
        className="col-start-2 text-center transition-opacity duration-150 motion-reduce:transition-none"
        style={{ opacity: axisOpacity(proximityPosition?.y) }}
      >
        {t('canvas.emotion.aroused')}
      </span>
      <span
        className="row-start-2 self-center transition-opacity duration-150 [writing-mode:vertical-rl] motion-reduce:transition-none"
        style={{ opacity: axisOpacity(proximityPosition?.x) }}
      >
        {t('canvas.emotion.close')}
      </span>
      <div
        role="radiogroup"
        tabIndex={-1}
        data-emotion-pad
        data-dragging={control.dragging}
        data-position-x={control.position.x}
        data-position-y={control.position.y}
        aria-label={t('canvas.emotion.pad')}
        className="relative col-start-2 row-start-2 grid aspect-square min-w-0 cursor-grab touch-none grid-cols-5 grid-rows-5 select-none active:cursor-grabbing"
        onKeyDown={keyboard}
        {...control.pointerHandlers}
        onPointerMove={(event) => {
          if (event.pointerType !== 'touch' && !control.dragging)
            setHover(
              emotionPadPointerPosition(
                event.clientX,
                event.clientY,
                event.currentTarget.getBoundingClientRect(),
              ),
            )
          control.pointerHandlers.onPointerMove(event)
        }}
        onPointerLeave={() => setHover(null)}
        onPointerUp={(event) => {
          control.pointerHandlers.onPointerUp(event)
          setHover(null)
        }}
        onPointerCancel={(event) => {
          control.pointerHandlers.onPointerCancel(event)
          setHover(null)
        }}
      >
        {canvasEmotionPresets.map((item, index) => {
          const active = item.id === preset.id
          const proximity = proximityPosition
            ? Math.max(
                0,
                1 -
                  Math.hypot(
                    proximityPosition.x - (index % 5),
                    proximityPosition.y - Math.floor(index / 5),
                  ) /
                    1.7,
              )
            : 0
          return (
            <Button
              key={item.id}
              variant="ghost"
              disabled={disabled}
              role="radio"
              aria-checked={active}
              aria-label={t(item.labelKey)}
              title={t(item.labelKey)}
              tabIndex={active ? 0 : -1}
              className="m-auto size-8 rounded-full p-0 hover:bg-transparent active:bg-transparent"
              onClick={(event) => {
                if (event.detail === 0) control.select(item)
              }}
            >
              <span
                className="pointer-events-none block size-1.5 rounded-full bg-contrast transition-[transform,opacity] duration-150 motion-reduce:transition-none"
                data-emotion-pad-dot
                style={{
                  transform: `scale(${1 + proximity * 0.9})`,
                  opacity: 0.28 + proximity * 0.5,
                }}
              />
            </Button>
          )
        })}
        <motion.div
          aria-hidden="true"
          data-emotion-pad-handle
          className="pointer-events-none absolute top-0 left-0 grid h-1/5 w-1/5 place-items-center"
          initial={false}
          animate={{
            x: `${control.position.x * 100}%`,
            y: `${control.position.y * 100}%`,
          }}
          transition={
            control.dragging || reducedMotion
              ? { duration: 0 }
              : { type: 'spring', stiffness: 420, damping: 32, mass: 0.65 }
          }
        >
          <span
            className={`block rounded-full ${control.dragging ? 'size-3.5' : 'size-3.5'}`}
            style={{
              background: 'var(--color-contrast)',
              boxShadow: '0 0 18px color-mix(in srgb, var(--color-contrast) 50%, transparent)',
            }}
          />
        </motion.div>
      </div>
      <span
        className="col-start-3 row-start-2 self-center justify-self-end transition-opacity duration-150 [writing-mode:vertical-rl] motion-reduce:transition-none"
        style={{
          opacity: axisOpacity(proximityPosition ? 4 - proximityPosition.x : undefined),
        }}
      >
        {t('canvas.emotion.distant')}
      </span>
      <span
        className="col-start-2 row-start-3 self-end text-center transition-opacity duration-150 motion-reduce:transition-none"
        style={{
          opacity: axisOpacity(proximityPosition ? 4 - proximityPosition.y : undefined),
        }}
      >
        {t('canvas.emotion.calm')}
      </span>
    </div>
  )
}
