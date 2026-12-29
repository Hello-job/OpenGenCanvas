import { Check, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { adminMessages } from '@/i18n/messages/admin'

type Item = { label: string; value: ReactNode; icon?: LucideIcon; visual?: ReactNode }

export function AdminOverview({ items }: { items: Item[] }) {
  return (
    <dl className="admin-overview mb-5 grid min-w-0 gap-3">
      {items.map(({ label, value, icon: Icon, visual }) => (
        <div
          key={label}
          className="rounded-admin-tile flex min-w-0 flex-col justify-between gap-2 bg-panel p-4 sm:px-5"
        >
          <dt className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
            {label}
            {Icon && <Icon aria-hidden className="size-[18px]" strokeWidth={1.6} />}
          </dt>
          <dd className="flex min-w-0 items-end justify-between gap-2 wrap-anywhere">
            {value ?? '—'}
            {visual}
          </dd>
        </div>
      ))}
    </dl>
  )
}

export function SettingsOverview({
  label,
  rows,
  loading,
  children,
}: {
  label: string
  rows: (Item & { overview?: boolean })[]
  loading: boolean
  children?: ReactNode
}) {
  if (loading)
    return (
      <div className="grid min-h-36 place-items-center rounded-content bg-panel">
        <Spinner aria-label={adminMessages.loadingRecords} />
      </div>
    )
  if (!rows.length) return null
  return (
    <section aria-label={label} className="admin-settings min-w-0">
      <AdminOverview items={rows.filter((item) => item.overview)} />
      <div className="rounded-content bg-panel p-5">
        {children}
        <dl className="admin-setting-values grid gap-x-10">
          {rows
            .filter((item) => !item.overview)
            .map(({ label: key, value }) => (
              <div key={key} className="grid min-w-0 content-start gap-1.5 py-3">
                <dt className="text-xs text-muted-foreground">{key}</dt>
                <dd className="wrap-anywhere">{value}</dd>
              </div>
            ))}
        </dl>
      </div>
    </section>
  )
}

export function OverviewFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string; count?: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="admin-overview mb-5 grid gap-3">
      {options.map((item) => (
        <button
          key={item.value}
          type="button"
          aria-pressed={value === item.value}
          className="admin-channel-tile rounded-admin-tile flex min-w-0 flex-col justify-between gap-2 bg-panel text-start"
          onClick={() => onChange(item.value)}
        >
          <span className="flex w-full items-center justify-between gap-1 text-sm">
            {item.label}
            {value === item.value && (
              <Check
                aria-hidden
                className="text-admin-emphasis size-5 shrink-0 rounded-full bg-panel p-1"
              />
            )}
          </span>
          <span className="text-2xl tabular-nums sm:text-[28px]">
            {item.count?.toLocaleString('zh-CN') ?? '—'}
          </span>
        </button>
      ))}
    </div>
  )
}
