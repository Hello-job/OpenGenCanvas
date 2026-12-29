import { AdminOverview } from '@/pages/admin/components/overview'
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
    <AdminOverview
      items={columns.map(({ key, label }) => {
        const max = Math.max(1, ...models.map((row) => row[key] ?? 0))
        const format = (value?: number) =>
          key === 'p95DurationMs' ? duration(value) : (value?.toLocaleString('zh-CN') ?? '—')
        return {
          label,
          value: format(data?.[key]),
          visual: models.length > 1 && (
            <span className="hidden h-7 w-2/5 items-end gap-0.5 sm:flex" aria-hidden>
              {models.map((row) => (
                <span
                  key={row.modelId}
                  className="bg-admin-chart max-w-2 flex-1 rounded-[2px]"
                  style={{ height: `${(100 * (row[key] ?? 0)) / max}%` }}
                  title={`${row.modelName || row.modelId} · ${label} ${format(row[key])}`}
                />
              ))}
            </span>
          ),
        }
      })}
    />
  )
}
