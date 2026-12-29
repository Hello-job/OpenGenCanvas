import type { components } from '@opengencanvas/contracts'
import { callLogMessages as messages } from '@/i18n/messages/call-logs'
import { duration } from '../../utils/format'

type Summary = components['schemas']['CallAnalytics']

export function DispatchSummary({ data }: { data?: Summary }) {
  const columns = [
    { key: 'requests', label: messages.dispatched },
    { key: 'activeUsers', label: messages.activeUsers },
    { key: 'p95DurationMs', label: messages.latencyP95 },
  ] as const
  const models = data?.models.slice(0, 12) ?? []
  return (
    <dl className="-mx-(--admin-gutter) -mt-3 mb-3 grid grid-cols-3 divide-x divide-line border-b border-line">
      {columns.map(({ key, label }) => {
        const max = Math.max(1, ...models.map((row) => row[key] ?? 0))
        const format = (value?: number) =>
          key === 'p95DurationMs' ? duration(value) : (value?.toLocaleString('zh-CN') ?? '—')
        return (
          <div key={key} className="min-w-0 px-(--admin-gutter) py-3">
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="mt-1 flex flex-wrap items-center justify-between gap-2 text-base font-semibold tracking-tight sm:text-xl">
              {format(data?.[key])}
              {models.length > 1 && (
                <span className="hidden h-7 w-2/5 items-end gap-0.5 sm:flex" aria-hidden>
                  {models.map((row) => (
                    <span
                      key={row.modelId}
                      className="bg-admin-violet/70 max-w-2 flex-1 rounded-[2px]"
                      style={{ height: `${(100 * (row[key] ?? 0)) / max}%` }}
                      title={`${row.modelName || row.modelId} · ${label} ${format(row[key])}`}
                    />
                  ))}
                </span>
              )}
            </dd>
          </div>
        )
      })}
    </dl>
  )
}
