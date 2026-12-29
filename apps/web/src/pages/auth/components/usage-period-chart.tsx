import { useState, type CSSProperties, type KeyboardEvent } from 'react'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { UsageWeek } from '@/pages/auth/utils/usage-history'

const monthFormat = new Intl.DateTimeFormat('zh-CN', { timeZone: 'UTC', month: 'short' })
const dateFormat = new Intl.DateTimeFormat('zh-CN', {
  timeZone: 'UTC',
  month: 'short',
  day: 'numeric',
})

// Adapted from beui.dev/r/line-chart.json, xy/scale.ts (MIT).
function axisStep(maximum: number) {
  const raw = Math.max(1, maximum / 2)
  const power = 10 ** Math.floor(Math.log10(raw))
  const fraction = raw / power
  return (fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 5 ? 5 : 10) * power
}

function scrollToRecent(node: HTMLDivElement | null) {
  if (node) node.scrollLeft = node.scrollWidth
}

export function UsagePeriodChart({
  weeks,
  metric,
  cumulative,
  label,
  formatValue,
  formatDetail,
}: {
  weeks: UsageWeek[]
  metric: 'sessions' | 'tokens'
  cumulative: boolean
  label: string
  formatValue: (value: number) => string
  formatDetail: (week: UsageWeek) => string
}) {
  const [cursor, setCursor] = useState<number | null>(null)
  const values = weeks.map((week) => week[metric])
  const step = axisStep(Math.max(...values))
  const ticks = [step * 2, step, 0]
  // The Beui bar plot scales values from zero. The line plot connects the
  // same normalized positions at the centers of the weekly hit areas.
  const heights = values.map((value) => (value / ticks[0]) * 100)
  const path = heights
    .map((height, index) => `${index === 0 ? 'M' : 'L'}${index + 0.5},${100 - height}`)
    .join('')
  const dates = weeks.map(({ endDate }) => new Date(`${endDate}T00:00:00Z`))
  const months = dates.map((date) => monthFormat.format(date))

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
    event.preventDefault()
    const next = index + (event.key === 'ArrowLeft' ? -1 : 1)
    event.currentTarget.parentElement
      ?.querySelector<HTMLButtonElement>(`[data-usage-week="${next}"]`)
      ?.focus()
  }

  return (
    <figure className="flex min-w-0 gap-2 pt-2">
      <div
        aria-hidden="true"
        className="grid h-32 shrink-0 grid-rows-[repeat(3,0)] content-between text-right text-sm text-muted-foreground tabular-nums"
      >
        {ticks.map((tick) => (
          <span key={tick} className="-translate-y-1/2 self-start">
            {formatValue(tick)}
          </span>
        ))}
      </div>
      <div ref={scrollToRecent} className="min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
        <div
          role="group"
          aria-label={label}
          className="relative grid min-w-[calc(var(--usage-weeks)*10px)] grid-rows-[8rem_1.5rem] pointer-coarse:min-w-[calc(var(--usage-weeks)*32px)]"
          style={
            {
              '--usage-weeks': weeks.length,
              gridTemplateColumns: `repeat(${weeks.length}, minmax(0, 1fr))`,
            } as CSSProperties
          }
        >
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-x-0 top-0 h-32 border-y border-line"
          >
            <span className="absolute inset-x-0 top-1/2 border-t border-line" />
          </div>
          {cumulative && (
            <svg
              aria-hidden="true"
              viewBox={`0 0 ${weeks.length} 100`}
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-x-0 top-0 h-32 w-full overflow-visible text-primary"
            >
              <path
                d={path}
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                vectorEffect="non-scaling-stroke"
              />
            </svg>
          )}
          {weeks.map((week, index) => {
            const end = dateFormat.format(dates[index])
            const start = dateFormat.format(new Date(`${week.date}T00:00:00Z`))
            const date = cumulative ? `截至 ${end}` : start === end ? start : `${start} – ${end}`
            const detail = formatDetail(week)
            const height = heights[index]
            return (
              <Tooltip
                key={week.date}
                asLabel
                content={`${date}\n${detail}`}
                className="whitespace-pre-line"
                anchorPoint={{ x: 0.5, y: 1 - height / 100 }}
              >
                <button
                  type="button"
                  aria-label={`${date} · ${detail}`}
                  data-usage-week={index}
                  tabIndex={(cursor ?? weeks.length - 1) === index ? 0 : -1}
                  onFocus={() => setCursor(index)}
                  onKeyDown={(event) => move(event, index)}
                  className="group relative row-start-1 flex items-end justify-center rounded-sm outline-none hover:bg-accent focus-visible:bg-accent focus-visible:ring-1 focus-visible:ring-ring"
                  style={{ gridColumn: index + 1 }}
                >
                  {cumulative ? (
                    <span
                      aria-hidden="true"
                      className="absolute size-2 translate-y-1/2 rounded-full bg-primary opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                      style={{ bottom: `${height}%` }}
                    />
                  ) : (
                    <span
                      aria-hidden="true"
                      className="w-[65%] max-w-3 rounded-t-[3px] bg-primary/75 group-hover:bg-primary group-focus-visible:bg-primary"
                      style={{ height: `${height}%` }}
                    />
                  )}
                </button>
              </Tooltip>
            )
          })}
          {months.map((month, index) =>
            month === months[index - 1] ? null : (
              <span
                key={index}
                aria-hidden="true"
                className={cn(
                  'row-start-2 self-end text-sm whitespace-nowrap text-muted-foreground',
                  index >= months.length - 2 && 'justify-self-end',
                )}
                style={{ gridColumn: index + 1 }}
              >
                {month}
              </span>
            ),
          )}
        </div>
      </div>
    </figure>
  )
}
