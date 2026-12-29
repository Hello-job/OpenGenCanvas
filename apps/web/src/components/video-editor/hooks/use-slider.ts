'use client'

import { type KeyboardEvent, type PointerEvent, useCallback, useRef, useState } from 'react'
import { capturePointer, releasePointer } from '@opengencanvas/ui/lib/beui/touch'

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v))

/** Nearest legal value on [min, max] for the given step. max counts as a
 * candidate when the step does not divide the range, so a pointer near the end
 * does not snap back onto the last whole step. */
export function snapSliderValue(next: number, min: number, max: number, step: number): number {
  // Neither case has a grid to walk. An empty range has exactly one legal
  // point, and a non-positive step only needs a clamp, which also keeps the
  // division below away from zero.
  if (!(max > min)) return min
  if (!(step > 0)) return clamp(next, min, max)
  const whole = Math.floor(Number(((max - min) / step).toFixed(6)))
  const lastWhole = Number((min + whole * step).toFixed(6))
  const toGrid = clamp(Math.round((next - min) / step) * step + min, min, lastWhole)
  const snapped = lastWhole < max && Math.abs(next - max) <= Math.abs(next - toGrid) ? max : toGrid
  return Number(snapped.toFixed(6))
}

export interface SliderOptions {
  value?: number
  defaultValue?: number
  onValueChange?: (value: number) => void
  /** One committed edit after a pointer gesture or keyboard step. */
  onValueCommit?: (value: number) => void
  onValueCancel?: () => void
  min?: number
  max?: number
  step?: number
  disabled?: boolean
  /** 从当前值开始水平拖动。仅点击时保留原值。 */
  relativeDrag?: boolean
  /** 对数刻度适用于变速倍数等大跨度正值。 */
  logarithmic?: boolean
  'aria-label'?: string
  /** Announced instead of the raw number — pass one when the value carries a
   * unit or a suffix ("72.5 kg", "35%"); a bare number needs no valueText. */
  formatValueText?: (value: number) => string
}

/**
 * Shared value + input plumbing for slider designs: controlled/uncontrolled
 * value, step snapping, pointer-capture drag along a track and arrow-key
 * control. Visuals and motion live in the component; this only owns the number.
 */
export function useSlider({
  value,
  defaultValue = 0,
  onValueChange,
  onValueCommit,
  onValueCancel,
  min = 0,
  max = 100,
  step = 1,
  disabled = false,
  relativeDrag = false,
  logarithmic = false,
  'aria-label': ariaLabel,
  formatValueText,
}: SliderOptions) {
  const trackRef = useRef<HTMLDivElement>(null)
  const sliderEl = useRef<HTMLElement | null>(null)
  // The state drives visuals. Move reads this ref instead, so the first
  // pointermove after pointerdown does not have to wait on a re-render.
  const draggingRef = useRef<number | null>(null)
  const origin = useRef<{ x: number; ratio: number; moved: boolean } | undefined>(undefined)
  const pending = useRef(defaultValue)
  const [internal, setInternal] = useState(defaultValue)
  const [dragging, setDragging] = useState(false)
  const controlled = value !== undefined
  // Collapse inverted or empty ranges and non-positive steps here, so that
  // percent, ticks and the keyboard maths never divide by zero or walk a
  // NaN grid.
  const lo = min
  const hi = max > min ? max : min
  const stride = step > 0 ? step : 1
  const current = clamp(controlled ? value : internal, lo, hi)
  const log = logarithmic && lo > 0 && hi > lo
  let percent = hi > lo ? ((current - lo) / (hi - lo)) * 100 : 0
  if (log) percent = (100 * Math.log(current / lo)) / Math.log(hi / lo)

  const commit = useCallback(
    (next: number) => {
      // 倍速下限 1/16 不是整百分位，步进从 0 计算，保留精确的 1× 和下限。
      const clean = Math.max(lo, snapSliderValue(next, log ? 0 : lo, hi, stride))
      pending.current = clean
      if (!controlled) setInternal(clean)
      onValueChange?.(clean)
    },
    [controlled, onValueChange, lo, hi, stride, log],
  )

  const commitFromX = useCallback(
    (clientX: number) => {
      const rect = trackRef.current?.getBoundingClientRect()
      if (!rect || rect.width === 0) return
      const start = origin.current
      if (start) {
        if (!start.moved && Math.abs(clientX - start.x) < 2) return
        start.moved = true
      }
      const ratio = clamp(
        start ? start.ratio + (clientX - start.x) / rect.width : (clientX - rect.left) / rect.width,
        0,
        1,
      )
      commit(log ? lo * (hi / lo) ** ratio : lo + ratio * (hi - lo))
    },
    [commit, lo, hi, log],
  )

  const onPointerDown = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (disabled || event.button !== 0 || draggingRef.current !== null) return
      event.preventDefault()
      // Start the drag first: capture is a convenience, and a browser that
      // refuses it — or a test DOM that has no pointer capture at all — must
      // not take the drag down with it.
      draggingRef.current = event.pointerId
      setDragging(true)
      capturePointer(event.currentTarget, event.pointerId)
      // A click on the track should land keyboard focus on the handle.
      sliderEl.current?.focus({ preventScroll: true })
      origin.current = relativeDrag
        ? { x: event.clientX, ratio: percent / 100, moved: false }
        : undefined
      commitFromX(event.clientX)
    },
    [disabled, commitFromX, relativeDrag, percent],
  )

  const onPointerMove = useCallback(
    (event: PointerEvent<HTMLDivElement>) => {
      if (draggingRef.current !== event.pointerId || disabled) return
      commitFromX(event.clientX)
    },
    [disabled, commitFromX],
  )

  const endDrag = useCallback(
    (pointerId: number, releaseX?: number) => {
      if (draggingRef.current !== pointerId) return
      draggingRef.current = null
      setDragging(false)
      if (releaseX !== undefined && !disabled) {
        commitFromX(releaseX)
        if (!origin.current || origin.current.moved) onValueCommit?.(pending.current)
      } else onValueCancel?.()
      origin.current = undefined
      if (trackRef.current) releasePointer(trackRef.current, pointerId)
    },
    [disabled, commitFromX, onValueCommit, onValueCancel],
  )

  const cancelDrag = useCallback(() => {
    const pointerId = draggingRef.current
    if (pointerId === null) return false
    endDrag(pointerId)
    return true
  }, [endDrag])

  const onKeyDown = useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (disabled) return
      const map: Record<string, number> = {
        ArrowRight: current + stride,
        ArrowUp: current + stride,
        ArrowLeft: current - stride,
        ArrowDown: current - stride,
        PageUp: current + stride * 10,
        PageDown: current - stride * 10,
        Home: lo,
        End: hi,
      }
      if (event.key in map) {
        event.preventDefault()
        event.stopPropagation()
        commit(map[event.key])
        if (!origin.current || origin.current.moved) onValueCommit?.(pending.current)
      }
    },
    [disabled, current, stride, lo, hi, commit, onValueCommit],
  )

  return {
    current,
    percent,
    dragging,
    min: lo,
    max: hi,
    step: stride,
    commit,
    cancelDrag,
    /** Pointer handlers for the track element — drag anywhere on it. */
    trackProps: {
      ref: trackRef,
      onPointerDown,
      onPointerMove,
      onPointerUp: (event: PointerEvent<HTMLDivElement>) => endDrag(event.pointerId, event.clientX),
      onPointerCancel: (event: PointerEvent<HTMLDivElement>) => endDrag(event.pointerId),
      onLostPointerCapture: (event: PointerEvent<HTMLDivElement>) => endDrag(event.pointerId),
    },
    /** ARIA + keyboard props for the focusable slider element. */
    sliderProps: {
      // Callback keeps the handle typed across button/div/motion hosts.
      ref: (node: HTMLElement | null) => {
        sliderEl.current = node
      },
      role: 'slider' as const,
      tabIndex: disabled ? -1 : 0,
      'aria-label': ariaLabel,
      'aria-valuemin': lo,
      'aria-valuemax': hi,
      'aria-valuenow': current,
      'aria-valuetext': formatValueText?.(current),
      'aria-disabled': disabled || undefined,
      onKeyDown,
    },
  }
}
