'use client'
// Adapted from https://beui.dev/r/heat-calendar.json (MIT).

import { motion, useReducedMotion } from 'motion/react'
import { useEffect, useMemo, useRef, useState } from 'react'
import type { CSSProperties, KeyboardEvent } from 'react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { useHoverCapable } from '@opengencanvas/ui/hooks/beui/use-hover-capable'
import { SPRING_PRESS } from '@opengencanvas/ui/lib/beui/ease'
import { cn } from '@opengencanvas/ui/lib/utils'

const steps = [0, 24, 46, 70, 94]
const lift = [1.3, 1.08, 1.03]
const arrows = { ArrowLeft: -7, ArrowRight: 7, ArrowUp: -1, ArrowDown: 1 }
const fill = (bucket: number) =>
  bucket === 0
    ? 'var(--color-secondary)'
    : `color-mix(in srgb, var(--color-primary) ${steps[bucket]}%, var(--color-secondary))`

const monthFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', month: 'short' })
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
})

interface HeatCalendarDay {
  date: string
  value: number
  detail: string
}

function scrollToRecent(node: HTMLDivElement | null) {
  if (node) node.scrollLeft = node.scrollWidth
}

export function HeatCalendar({ days, label }: { days: HeatCalendarDay[]; label: string }) {
  const reduce = useReducedMotion()
  const canHover = useHoverCapable()
  const [active, setActive] = useState<number | null>(null)
  const [cursor, setCursor] = useState<number | null>(null)
  const grid = useRef<HTMLDivElement>(null)
  const lastIndex = days.length - 1
  const max = Math.max(1, ...days.map(({ value }) => value))
  const dates = useMemo(
    () =>
      days.map(({ date }) => {
        const day = new Date(`${date}T00:00:00Z`)
        return { day, label: dateFormat.format(day) }
      }),
    [days],
  )
  const firstDay = (dates[0].day.getUTCDay() + 6) % 7
  const weeks = Math.ceil((firstDay + days.length) / 7)
  const months = dates.flatMap(({ day }, index) =>
    index === 0 || day.getUTCDate() === 1
      ? [{ week: Math.floor((index + firstDay) / 7), label: monthFormat.format(day) }]
      : [],
  )
  const activeSlot = active === null ? null : active + firstDay
  const detailOpen = active !== null

  useEffect(() => {
    if (!detailOpen) return
    // Dismiss the calendar detail before the enclosing settings dialog handles Escape.
    const dismiss = (event: globalThis.KeyboardEvent) => {
      if (event.key !== 'Escape') return
      event.preventDefault()
      event.stopPropagation()
      setActive(null)
    }
    window.addEventListener('keydown', dismiss, true)
    return () => window.removeEventListener('keydown', dismiss, true)
  }, [detailOpen])

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (!(event.key in arrows)) return
    event.preventDefault()
    const offset = arrows[event.key as keyof typeof arrows]
    const row = ((index + firstDay) % 7) + offset
    if (Math.abs(offset) === 1 && (row < 0 || row > 6)) return
    grid.current?.querySelector<HTMLButtonElement>(`[data-heat-cell="${index + offset}"]`)?.focus()
  }

  return (
    <figure className="@container w-full space-y-3">
      <div ref={scrollToRecent} className="overflow-x-auto overscroll-x-contain">
        <div
          ref={grid}
          role="group"
          aria-label={label}
          className="grid w-max grid-rows-[repeat(7,var(--heat-calendar-pitch))_24px] [--heat-calendar-pitch:clamp(12px,calc(100cqw/var(--heat-calendar-weeks)),20px)] pointer-coarse:[--heat-calendar-pitch:32px]"
          style={
            {
              '--heat-calendar-weeks': weeks,
              gridTemplateColumns: `repeat(${weeks}, var(--heat-calendar-pitch))`,
            } as CSSProperties
          }
        >
          {months.map(({ week, label }) => (
            <span
              key={week}
              aria-hidden="true"
              className={cn(
                'self-end pl-0.5 text-sm whitespace-nowrap text-muted-foreground',
                week >= weeks - 2 && 'justify-self-end',
              )}
              style={{ gridColumn: week + 1, gridRow: 8 }}
            >
              {label}
            </span>
          ))}
          {days.map(({ date, value, detail }, index) => {
            const slot = index + firstDay
            const week = Math.floor(slot / 7)
            const day = slot % 7
            const dateLabel = dates[index].label
            const bucket = value === 0 ? 0 : Math.max(1, Math.min(4, Math.floor((value / max) * 5)))
            const distance =
              activeSlot === null
                ? Infinity
                : Math.max(
                    Math.abs(Math.floor(activeSlot / 7) - week),
                    Math.abs((activeSlot % 7) - day),
                  )
            const scale = !reduce && canHover ? (lift[distance] ?? 1) : 1
            return (
              <Tooltip
                key={date}
                asLabel
                content={`${dateLabel}\n${detail}`}
                className="whitespace-pre-line"
                open={active === index}
                onOpenChange={(open) =>
                  setActive((previous) => (open ? index : previous === index ? null : previous))
                }
              >
                <button
                  type="button"
                  aria-label={`${dateLabel} · ${detail}`}
                  data-heat-cell={index}
                  tabIndex={(cursor ?? lastIndex) === index ? 0 : -1}
                  onFocus={() => setCursor(index)}
                  onKeyDown={(event) => move(event, index)}
                  onClick={(event) => {
                    if (event.detail === 0)
                      setActive((previous) => (previous === index ? null : index))
                  }}
                  className={cn(
                    'relative isolate grid size-full place-items-center rounded-sm focus-visible:outline-1 focus-visible:-outline-offset-2 focus-visible:outline-foreground',
                    active === index && 'z-10',
                  )}
                  style={{ gridColumn: week + 1, gridRow: day + 1 }}
                >
                  <motion.span
                    aria-hidden="true"
                    className={cn(
                      'pointer-events-none block size-[calc(var(--heat-calendar-pitch)_-_4px)] rounded-[3px] pointer-coarse:size-4',
                      active === index && 'ring-1 ring-foreground/60',
                    )}
                    style={{ background: fill(bucket) }}
                    initial={reduce ? false : { opacity: 0, scale: 0.4 }}
                    animate={{ opacity: 1, scale }}
                    transition={reduce ? { duration: 0 } : SPRING_PRESS}
                  />
                </button>
              </Tooltip>
            )
          })}
        </div>
      </div>
      <figcaption className="flex flex-wrap items-center justify-between gap-2 text-sm text-muted-foreground">
        <span>
          {dateFormat.format(dates[0].day)} – {dateFormat.format(dates[lastIndex].day)}
        </span>
        <span className="flex items-center gap-1.5">
          少
          {steps.map((step, index) => (
            <span
              key={step}
              aria-hidden="true"
              className="size-3.5 rounded-sm"
              style={{ background: fill(index) }}
            />
          ))}
          多
        </span>
      </figcaption>
    </figure>
  )
}
