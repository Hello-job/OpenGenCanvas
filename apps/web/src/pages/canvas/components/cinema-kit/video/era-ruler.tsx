import {
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from 'react'
import {
  animate,
  motion,
  useMotionValue,
  useMotionValueEvent,
  useReducedMotion,
  useTransform,
  type MotionValue,
} from 'motion/react'
import { wrap } from './reel'

export const rulerInterval = 168
const tickWidth = rulerInterval / 10
const wheelPause = 120
const spring = { type: 'spring', stiffness: 400, damping: 28 } as const

export function eraWheelDelta(horizontal: number, vertical: number) {
  return (Math.abs(horizontal) > Math.abs(vertical) ? horizontal : vertical) * 1.5
}

export function eraTarget(pixels: number, velocity = 0) {
  // Drag releases project 150 ms ahead. Wheel events already include OS inertia.
  return Math.round((pixels + velocity * 0.15) / rulerInterval)
}

export function eraTick(pixels: number) {
  return Math.round(pixels / tickWidth)
}

export function eraDistance(offset: number, count: number) {
  return wrap(offset + count / 2, count) - count / 2
}

type Gesture = {
  id: number
  start: number
  origin: number
  moved: boolean
}

export function useRuler(
  index: number,
  count: number,
  commit: (index: number) => void,
  tick: (speed: number) => void,
) {
  const position = useMotionValue(index * rulerInterval)
  const reduce = useReducedMotion()
  const target = useRef(index)
  const gesture = useRef<Gesture | null>(null)
  const previous = useRef({ pixels: index * rulerInterval, time: 0, velocity: 0 })
  const wheelTimer = useRef<number | undefined>(undefined)
  const stage = useRef<HTMLDivElement>(null)
  const [scrubbing, setScrubbing] = useState(false)
  const suppressClick = useRef(false)

  useMotionValueEvent(position, 'change', (pixels) => {
    const sample = previous.current
    const now = performance.now()
    const elapsed = now - sample.time
    const changed = eraTick(sample.pixels) !== eraTick(pixels)
    if (elapsed > 0) sample.velocity = ((pixels - sample.pixels) * 1000) / elapsed
    sample.pixels = pixels
    sample.time = now
    if (changed) tick(sample.velocity)
  })

  function interrupt() {
    window.clearTimeout(wheelTimer.current)
    position.stop()
  }
  function snap(destination: number, velocity = 0) {
    interrupt()
    target.current = destination
    const next = wrap(destination, count)
    if (reduce) {
      position.jump(destination * rulerInterval)
      setScrubbing(false)
    } else {
      animate(position, destination * rulerInterval, {
        ...spring,
        velocity,
        onComplete: () => setScrubbing(false),
      })
    }
    // Keep the final choice even if the user switches tabs while the spring settles.
    if (next !== index) commit(next)
  }

  useLayoutEffect(() => {
    const offset = eraDistance(index - target.current, count)
    if (!offset) return
    window.clearTimeout(wheelTimer.current)
    gesture.current = null
    target.current += offset
    const pixels = target.current * rulerInterval
    previous.current = { pixels, time: 0, velocity: 0 }
    position.jump(pixels)
    setScrubbing(false)
  }, [index, count, position])

  const finishWheel = useEffectEvent(() => snap(eraTarget(position.get())))
  useEffect(() => {
    const element = stage.current
    if (!element) return
    function scroll(event: WheelEvent) {
      if (event.ctrlKey) return
      event.preventDefault()
      event.stopPropagation()
      if (gesture.current) return
      const delta = eraWheelDelta(event.deltaX, event.deltaY)
      if (!delta) return
      position.stop()
      setScrubbing(true)
      position.set(position.get() + delta)
      window.clearTimeout(wheelTimer.current)
      wheelTimer.current = window.setTimeout(finishWheel, wheelPause)
    }
    element.addEventListener('wheel', scroll, { passive: false })
    return () => {
      element.removeEventListener('wheel', scroll)
      window.clearTimeout(wheelTimer.current)
      position.stop()
    }
  }, [position])

  function down(event: PointerEvent<HTMLDivElement>) {
    if (
      !event.isPrimary ||
      event.button !== 0 ||
      (event.target as Element).closest('[data-reel-control]')
    )
      return
    event.preventDefault()
    interrupt()
    suppressClick.current = false
    const origin = position.get()
    gesture.current = { id: event.pointerId, start: event.clientX, origin, moved: false }
    previous.current.velocity = 0
  }
  function move(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current
    if (!drag || drag.id !== event.pointerId) return
    const dx = drag.start - event.clientX
    if (!drag.moved && Math.abs(dx) > 4) {
      event.currentTarget.setPointerCapture(drag.id)
      setScrubbing(true)
      drag.moved = true
      suppressClick.current = true
    }
    position.set(drag.origin + dx)
  }
  function release(event: PointerEvent<HTMLDivElement>) {
    const drag = gesture.current
    if (!drag || event.pointerId !== drag.id) return
    gesture.current = null
    const speed = drag.moved ? previous.current.velocity : 0
    snap(eraTarget(position.get(), speed), speed)
  }
  return {
    position,
    scrubbing,
    step: (by: number) => snap(target.current + by),
    select: (choice: number) => {
      const offset = eraDistance(choice - target.current, count)
      if (offset) snap(target.current + offset)
    },
    bind: {
      ref: stage,
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: release,
      onPointerCancel: release,
      onLostPointerCapture: release,
      onPointerLeave: (event: PointerEvent<HTMLDivElement>) => {
        if (!gesture.current?.moved) release(event)
      },
      onClickCapture: (event: React.MouseEvent<HTMLDivElement>) => {
        if (
          suppressClick.current &&
          event.detail &&
          !(event.target as Element).closest('[data-reel-control]')
        ) {
          event.preventDefault()
          event.stopPropagation()
          suppressClick.current = false
        }
      },
      onKeyDown: (event: React.KeyboardEvent<HTMLDivElement>) => {
        if ((event.target as Element).closest('[data-sound]')) return
        const delta =
          event.key === 'ArrowLeft' || event.key === 'ArrowUp'
            ? -1
            : event.key === 'ArrowRight' || event.key === 'ArrowDown'
              ? 1
              : 0
        if (delta) {
          event.preventDefault()
          snap(target.current + delta)
        }
      },
    },
  }
}

function Year({
  position,
  index,
  count,
  label,
  selected,
  select,
}: {
  position: MotionValue<number>
  index: number
  count: number
  label: string
  selected: boolean
  select: (index: number) => void
}) {
  const offset = useTransform(position, (value) =>
    eraDistance(index - value / rulerInterval, count),
  )
  const x = useTransform(offset, (value) => value * 100 + '%')
  const distance = useTransform(offset, Math.abs)
  const scale = useTransform(distance, [0, 1], [28 / 18, 1])
  const opacity = useTransform(distance, [0, 0.5, 1], [1, 0.72, 0.58])
  return (
    <motion.button
      type="button"
      aria-pressed={selected}
      tabIndex={selected ? 0 : -1}
      style={{ x, scale, opacity }}
      onClick={() => select(index)}
    >
      {label}
    </motion.button>
  )
}

export function EraRuler({
  position,
  labels,
  selected,
  select,
}: {
  position: MotionValue<number>
  labels: string[]
  selected: number
  select: (index: number) => void
}) {
  const x = useTransform(
    position,
    (value) => (-wrap(value, rulerInterval) * 100) / (rulerInterval * 6) + '%',
  )
  return (
    <>
      <div className="reel-ruler" aria-hidden>
        <motion.div style={{ x }} />
        <i />
      </div>
      <div className="reel-years">
        {labels.map((label, index) => (
          <Year
            key={label}
            label={label}
            index={index}
            count={labels.length}
            position={position}
            selected={selected === index}
            select={select}
          />
        ))}
      </div>
    </>
  )
}
