import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { useMotionValueEvent, useReducedMotion, useSpring } from 'motion/react'

export function wrap(position: number, length: number) {
  return ((position % length) + length) % length
}

// One notch for a mouse, continuous displacement for high-resolution trackpads.
export function wheelTravel(x: number, y: number, mode: number) {
  const amount = Math.abs(x) > Math.abs(y) ? x : y
  const slots = mode === 1 ? amount / 3 : mode === 2 ? amount : amount / 100
  return Math.max(-3, Math.min(3, slots))
}

type Drag = { id: number; x: number; y: number; origin: number; active: boolean }
export function useReel(
  index: number,
  count: number,
  commit: (index: number) => void,
  tick: (velocity: number) => void,
) {
  const ref = useRef<HTMLDivElement>(null)
  const reduced = useReducedMotion()
  const axis = useSpring(index, { stiffness: 380, damping: 36, mass: 0.85 })
  const [position, setPosition] = useState(index)
  const target = useRef(index)
  const drag = useRef<Drag | null>(null)
  const suppress = useRef(false)
  const wheel = useRef({ offset: 0, time: -Infinity })
  const lastTick = useRef(index)
  useMotionValueEvent(axis, 'change', (value) => {
    setPosition(value)
    const slot = Math.round(value)
    if (lastTick.current !== slot) {
      lastTick.current = slot
      tick(axis.getVelocity() * 300)
    }
  })
  function animate(n: number) {
    if (reduced) axis.jump(n)
    else axis.set(n)
  }
  function select(n: number) {
    const previous = target.current
    target.current = n
    animate(n)
    if (wrap(previous, count) !== wrap(n, count)) commit(wrap(n, count))
  }
  function step(delta: number) {
    if (drag.current) return
    wheel.current.offset = 0
    select(target.current + delta)
  }
  const reset = useEffectEvent((value: number) => {
    if (wrap(target.current, count) === value) return
    drag.current = null
    target.current = value
    lastTick.current = value
    wheel.current.offset = 0
    axis.jump(value)
  })
  useEffect(() => reset(index), [index, count])
  const spin = useEffectEvent((event: WheelEvent) => {
    if (event.ctrlKey) return
    event.preventDefault()
    event.stopPropagation()
    if (drag.current) return
    const change = wheelTravel(event.deltaX, event.deltaY, event.deltaMode)
    const state = wheel.current
    if (event.timeStamp - state.time > 150) state.offset = 0
    state.time = event.timeStamp
    state.offset += change
    const delta = Math.trunc(state.offset + Math.sign(state.offset) * 0.5)
    if (delta) {
      state.offset -= delta
      select(target.current + delta)
    } else if (!reduced) {
      axis.set(target.current + state.offset)
    }
  })
  const settle = useEffectEvent(() => {
    if (!drag.current) animate(target.current)
  })
  useEffect(() => {
    const el = ref.current
    if (!el) return
    let timeout: number
    function onWheel(event: WheelEvent) {
      spin(event)
      window.clearTimeout(timeout)
      timeout = window.setTimeout(settle, 130)
    }
    el.addEventListener('wheel', onWheel, { passive: false })
    return () => {
      window.clearTimeout(timeout)
      el.removeEventListener('wheel', onWheel)
    }
  }, [])
  function down(e: PointerEvent<HTMLDivElement>) {
    if (!e.isPrimary || e.button !== 0 || (e.target as Element).closest('[data-reel-control]'))
      return
    suppress.current = false
    const origin = e.target as Element
    origin.setPointerCapture(e.pointerId)
    wheel.current.offset = 0
    drag.current = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      origin: axis.get(),
      active: false,
    }
  }
  function move(e: PointerEvent<HTMLDivElement>) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    const dx = e.clientX - d.x,
      dy = e.clientY - d.y
    const shift = Math.abs(dy) > Math.abs(dx) ? dy : dx
    if (!d.active) {
      if (Math.abs(shift) < 4) return
      e.currentTarget.setPointerCapture(d.id)
      d.active = true
      suppress.current = true
    }
    const size = Math.min(607, e.currentTarget.clientWidth) * 0.495
    const next = d.origin - shift / Math.max(1, size)
    axis.jump(reduced ? Math.round(next) : next)
  }
  function finish(e: PointerEvent<HTMLDivElement>, cancel = false) {
    const d = drag.current
    if (!d || e.pointerId !== d.id) return
    drag.current = null
    if (d.active) select(cancel ? target.current : Math.round(axis.get()))
  }
  function key(e: KeyboardEvent<HTMLDivElement>) {
    if ((e.target as Element).closest('[data-sound]')) return
    const delta =
      e.key === 'ArrowLeft' || e.key === 'ArrowUp'
        ? -1
        : e.key === 'ArrowRight' || e.key === 'ArrowDown'
          ? 1
          : 0
    if (delta) {
      e.preventDefault()
      step(delta)
    }
  }
  return {
    position,
    step,
    bind: {
      ref,
      onPointerDown: down,
      onPointerMove: move,
      onPointerUp: (e: PointerEvent<HTMLDivElement>) => finish(e),
      onPointerCancel: (e: PointerEvent<HTMLDivElement>) => finish(e, true),
      onLostPointerCapture: (e: PointerEvent<HTMLDivElement>) => {
        if (!e.currentTarget.hasPointerCapture(e.pointerId)) finish(e, true)
      },
      onKeyDown: key,
      onClickCapture: (e: React.MouseEvent<HTMLDivElement>) => {
        if (suppress.current && e.detail && !(e.target as Element).closest('[data-reel-control]')) {
          e.preventDefault()
          e.stopPropagation()
          suppress.current = false
        }
      },
    },
  }
}
