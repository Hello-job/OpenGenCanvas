import { cn } from '@opengencanvas/ui/lib/utils'
// Adapted from Beautiful UI loading-state.tsx (MIT, Shane Levine, 2026).
// Source registry and controlled-state adaptations: docs/beautifului-agent-port.md.
import { useEffect, useState } from 'react'
import './motion.css'
const chevron = Array.from({ length: 9 }, (_, i) => {
  const r = Math.floor(i / 3),
    c = i % 3
  return (c + Math.abs(r - 1)) * 90
})

const ORBIT_ORDER = [0, 1, 2, 5, 8, 7, 6, 3]
const orbit = Array.from({ length: 9 }, (_, i) => {
  const k = ORBIT_ORDER.indexOf(i)
  return k === -1 ? null : k * 110
})

const PATTERNS: Record<string, { delays: (number | null)[]; dur: number; round: boolean }> = {
  Drive: { delays: chevron, dur: 650, round: false },
  Dots: { delays: chevron, dur: 650, round: true },
  Orbit: { delays: orbit, dur: 950, round: false },
}

export function LoaderGrid({
  delays,
  dur,
  round,
}: {
  delays: (number | null)[]
  dur: number
  round: boolean
}) {
  return (
    <span aria-hidden className="grid shrink-0 grid-cols-[repeat(3,4px)] gap-px">
      {delays.map((delay, index) => (
        <span
          key={index}
          className={cn(
            `size-1 bg-foreground motion-reduce:animate-none! ${round ? 'rounded-full' : 'rounded-[1px]'}`,
          )}
          style={{
            opacity: delay === null ? 0.07 : 0.15,
            animation:
              delay === null ? 'none' : `beautiful-pixel ${dur}ms ease-in-out ${delay}ms infinite`,
          }}
        />
      ))}
    </span>
  )
}

export function LoadingState({
  label = '思考中',
  startedAt,
}: {
  label?: string
  startedAt?: string
}) {
  const [now, setNow] = useState<number | null>(null)
  useEffect(() => {
    if (!startedAt) return
    setNow(Date.now())
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [startedAt])
  const start = startedAt ? Date.parse(startedAt) : NaN
  const seconds =
    now !== null && Number.isFinite(start) ? Math.max(0, Math.floor((now - start) / 1000)) : null
  return (
    <div
      className="beautiful-agent flex min-h-8 items-center gap-2.5 text-sm"
      data-slot="agent-loading"
    >
      <LoaderGrid {...PATTERNS.Dots} />
      <span role="status" className="beautiful-shimmer font-medium">
        {label}
      </span>
      {seconds !== null && (
        <span aria-hidden="true" className="text-muted-foreground tabular-nums">
          {seconds < 60 ? `${seconds}s` : `${Math.floor(seconds / 60)}m ${seconds % 60}s`}
        </span>
      )}
    </div>
  )
}
