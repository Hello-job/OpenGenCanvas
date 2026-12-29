import { useEffect, useRef, useState, type PointerEvent, type KeyboardEvent } from 'react'
import { useReducedMotion } from '@/hooks/use-reduced-motion'
import { colorWheelSwatches as SWATCHES } from '@/constants/group-palette'
import { cn } from '@opengencanvas/ui/lib/utils'

const spectrum =
  'bg-[conic-gradient(#e94457,#ee574e,#f76f45,#f9953f,#f6c138,#dcdb36,#b5e937,#82ef41,#46f557,#1af379,#10f0ad,#0cedd9,#18dee8,#27caf6,#32affb,#3f94fe,#5579ff,#705efe,#9650fa,#c14cf2,#e347e2,#f246c1,#f746a4,#ef467e,#e94457)]'
const outEase = 'cubic-bezier(0.33, 1, 0.68, 1)'
const restEase = 'cubic-bezier(0.45, 0, 0.25, 1)'

function neighborOffset(index: number, active: number | null) {
  if (active === null || index === active) return { x: 0, y: 0 }
  const dx = SWATCHES[index].x - SWATCHES[active].x
  const dy = SWATCHES[index].y - SWATCHES[active].y
  const distance = Math.hypot(dx, dy)
  const falloff = Math.max(0, 1 - distance / 46)
  const amount = 30 * falloff ** 2 * (3 - 2 * falloff)
  return { x: (amount * dx) / distance, y: (amount * dy) / distance }
}

// The reviewed preview implementation: same single-layer swatches, colors and transitions.
export function ColorWheel({
  value,
  disabled = false,
  onChange,
}: {
  value: string
  disabled?: boolean
  onChange: (color: string) => void
}) {
  const [hovered, setHovered] = useState<number | null>(null)
  const [focused, setFocused] = useState<number | null>(null)
  const [pressed, setPressed] = useState<number | null>(null)
  const [tabStop, setTabStop] = useState(18)
  const pressedRef = useRef<number | null>(null)
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const reduced = useReducedMotion()
  const active = disabled ? null : (focused ?? hovered)

  function hit(event: PointerEvent<HTMLDivElement>) {
    const bounds = event.currentTarget.getBoundingClientRect()
    if (!bounds.width || !bounds.height) return null
    const x = ((event.clientX - bounds.left) / bounds.width - 0.5) * 100
    const y = ((event.clientY - bounds.top) / bounds.height - 0.5) * 100
    for (let index = SWATCHES.length - 1; index >= 0; index--) {
      const swatch = SWATCHES[index]
      if (Math.hypot(x - swatch.x, y - swatch.y) <= 9.464) return index
    }
    return null
  }

  function clearPress() {
    pressedRef.current = null
    setPressed(null)
  }

  function choose(index: number) {
    const { color } = SWATCHES[index]
    if (!disabled && color !== value) onChange(color)
  }

  useEffect(() => {
    if (disabled) {
      pressedRef.current = null
      setPressed(null)
      setHovered(null)
      setFocused(null)
    }
  }, [disabled])

  function navigate(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const steps: Record<string, number> = {
      ArrowRight: 1,
      ArrowDown: 1,
      ArrowLeft: -1,
      ArrowUp: -1,
    }
    let next
    if (event.key in steps) next = (index + steps[event.key] + SWATCHES.length) % SWATCHES.length
    else if (event.key === 'Home') next = 0
    else if (event.key === 'End') next = SWATCHES.length - 1
    else return
    event.preventDefault()
    event.stopPropagation()
    setTabStop(next)
    buttons.current[next]?.focus()
  }

  return (
    <div
      className={cn(
        '[container-type:inline-size] relative isolate size-56 max-w-full shrink-0 touch-manipulation select-none',
        active !== null && 'cursor-pointer',
      )}
      tabIndex={-1}
      aria-disabled={disabled}
      data-slot="color-wheel"
      role="toolbar"
      aria-label="调色盘"
      data-reduced-motion={reduced}
      onPointerMove={(event) => {
        if (!disabled && event.pointerType === 'mouse') setHovered(hit(event))
      }}
      onPointerDown={(event) => {
        if (disabled || !event.isPrimary || event.button !== 0) return
        event.stopPropagation()
        const index = hit(event)
        pressedRef.current = index
        setPressed(index)
        event.currentTarget.setPointerCapture(event.pointerId)
      }}
      onPointerUp={(event) => {
        const index = hit(event)
        const shouldSelect = event.isPrimary && index !== null && index === pressedRef.current
        clearPress()
        if (shouldSelect && index !== null) choose(index)
      }}
      onPointerCancel={clearPress}
      onLostPointerCapture={clearPress}
      onPointerLeave={() => setHovered(null)}
    >
      {[
        '[mask-image:radial-gradient(closest-side,transparent_calc(100%_-_2.8cqw),#000_calc(100%_-_2.8cqw))] opacity-55 blur-[7.5cqw]',
        '[mask-image:radial-gradient(closest-side,transparent_calc(100%_-_1.25cqw),#000_calc(100%_-_1.25cqw))] opacity-90 blur-[2.5cqw]',
        '[mask-image:radial-gradient(closest-side,transparent_calc(100%_-_0.47cqw),#000_calc(100%_-_0.47cqw))]',
      ].map((effect) => (
        <span
          key={effect}
          aria-hidden="true"
          className={cn('pointer-events-none absolute inset-[10%] rounded-full', spectrum, effect)}
        />
      ))}
      {SWATCHES.map((swatch, index) => {
        const lit = active === index
        const offset = reduced ? { x: 0, y: 0 } : neighborOffset(index, active)
        const displaced = offset.x !== 0 || offset.y !== 0
        return (
          <button
            key={swatch.color}
            ref={(element) => {
              buttons.current[index] = element
            }}
            type="button"
            className="pointer-events-none absolute m-0 aspect-square w-[18.928%] appearance-none rounded-full border-0 p-0 shadow-[inset_0_1px_0_light-dark(rgb(255_255_255/0.5),rgb(255_255_255/0.22)),inset_0_-2px_3px_light-dark(rgb(0_0_0/0.07),rgb(0_0_0/0.12)),0_1px_1px_light-dark(rgb(0_0_0/0.1),rgb(0_0_0/0.34)),0_3px_5px_light-dark(rgb(0_0_0/0.08),rgb(0_0_0/0.28)),0_6px_12px_light-dark(rgb(0_0_0/0.07),rgb(0_0_0/0.26)),0_14px_26px_light-dark(rgb(0_0_0/0.06),rgb(0_0_0/0.24)),0_28px_52px_light-dark(rgb(0_0_0/0.05),rgb(0_0_0/0.2))] outline-offset-[3px] transition-[scale,translate] focus-visible:outline-2 focus-visible:outline-[light-dark(#171717,#fafafa)] motion-reduce:transition-none"
            disabled={disabled}
            aria-label={swatch.name}
            aria-pressed={value === swatch.color}
            tabIndex={index === tabStop ? 0 : -1}
            data-color={swatch.color}
            data-lit={lit || undefined}
            style={{
              left: `${50 + swatch.x}%`,
              top: `${50 + swatch.y}%`,
              translate: `calc(-50% + ${offset.x}%) calc(-50% + ${offset.y}%)`,
              scale: reduced ? 1 : (lit ? 1.38 : 1) * (!disabled && pressed === index ? 0.92 : 1),
              transitionDuration: `${!disabled && pressed === index ? 110 : lit ? 220 : 620}ms, ${displaced ? 240 : 520}ms`,
              transitionTimingFunction: `${pressed === index || lit ? outEase : restEase}, ${displaced ? outEase : restEase}`,
              backgroundColor: swatch.color,
            }}
            onFocus={() => {
              setFocused(index)
              setTabStop(index)
            }}
            onBlur={() => setFocused(null)}
            onKeyDown={(event) => navigate(event, index)}
            onClick={(event) => {
              if (event.detail === 0) choose(index)
            }}
          />
        )
      })}
    </div>
  )
}
