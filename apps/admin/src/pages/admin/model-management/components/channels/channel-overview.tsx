import { useState } from 'react'
import { Check, ChevronRight, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { ProviderIcon } from '@/components/icons/provider-icon'
import { FormSelect } from '@/components/ui/form-select'
import { adminMessages as messages } from '@/i18n/messages/admin'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { AdminSearch, AdminToolbar } from '@/pages/admin/components/list-layout'
import type { Connection, Published } from '../../types'
import type { useRouteHealth } from '../../hooks/use-route-health'
import { useRelayCatalog } from '../../hooks/use-relay-catalog'
import { channelRequestTotal } from '../../utils/workspace'
import { RelayIcon } from './relay-icon'

export function ChannelOverview({
  actor,
  connections,
  models,
  selected,
  health,
  picker,
  setPicker,
  onSelect,
}: {
  actor: string
  connections: Connection[]
  models: Published[]
  selected?: Connection
  health: ReturnType<typeof useRouteHealth>
  picker: 'filter' | 'add' | null
  setPicker: (value: 'filter' | 'add' | null) => void
  onSelect: (id?: string) => void
}) {
  const [keyword, setKeyword] = useState('')
  const catalog = useRelayCatalog(actor)
  const plugins = new Map(catalog.data?.plugins.map((p) => [p.baseUrl, p]))
  const [status, setStatus] = useState('')
  const rows = connections.filter(
    (c) =>
      (c.name + ' ' + c.baseUrl).toLowerCase().includes(keyword.trim().toLowerCase()) &&
      (!status || c.enabled === (status === 'enabled')),
  )
  const counts = new Map<string, number>()
  for (const row of models) counts.set(row.connectionId, (counts.get(row.connectionId) ?? 0) + 1)
  const traffic = health.isError ? undefined : health.data
  const total = channelRequestTotal(connections, traffic)
  const visible = connections.slice(0, 3)
  if (selected && !visible.includes(selected)) visible[2] = selected
  function close() {
    setPicker(null)
    setKeyword('')
    setStatus('')
  }
  function tile(row?: Connection) {
    const current = selected?.id === row?.id
    const requests = row ? traffic?.get(row.id)?.requests24h : total
    return (
      <button
        type="button"
        key={row?.id}
        aria-pressed={current}
        className="admin-channel-tile rounded-admin-tile flex min-w-0 flex-col items-start bg-panel text-start"
        onClick={() => onSelect(current ? undefined : row?.id)}
      >
        <span className="flex w-full items-center gap-1.5">
          <span className="truncate" title={row?.name}>
            {row?.name ?? flow.allChannels}
          </span>
          {current && (
            <Check
              aria-hidden
              className="text-admin-emphasis ms-auto size-5 shrink-0 rounded-full bg-panel p-1 sm:size-6"
            />
          )}
        </span>
        <span className="mt-1 flex flex-wrap gap-x-2 text-xs text-muted-foreground">
          {flow.modelCount(row ? (counts.get(row.id) ?? 0) : models.length)}
          {row && !row.enabled && <span className="text-warning">{flow.statusDisabled}</span>}
        </span>
        <span
          className="mt-auto flex max-w-full items-baseline gap-1.5 pt-2 text-sm"
          title={flow.recent}
        >
          <span className="sr-only">{flow.recent}</span>
          {requests === undefined ? (
            flow.notAvailable
          ) : (
            <>
              <span className="truncate text-[1.8em] leading-tight">
                {requests.toLocaleString('zh-CN')}
              </span>
              {flow.callUnit}
            </>
          )}
        </span>
      </button>
    )
  }
  function option(row: Connection) {
    const plugin = plugins.get(row.baseUrl)
    return (
      <button
        type="button"
        key={row.id}
        aria-pressed={selected?.id === row.id}
        className="rounded-admin-tile hover:border-admin-outline aria-pressed:bg-admin-tint flex min-h-[62px] min-w-0 items-center gap-3 border border-border bg-panel px-3 py-2 text-start hover:bg-accent aria-pressed:border-primary"
        onClick={() => {
          onSelect(row.id)
          close()
        }}
      >
        {plugin || row.provider === 'openai-compatible' ? (
          <RelayIcon plugin={plugin} name={row.name} />
        ) : (
          <ProviderIcon provider={row.provider} className="size-7 shrink-0 rounded-md text-soft" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate" title={row.name}>
            {row.name}
          </span>
          <span className="mt-0.5 block truncate text-xs text-muted-foreground">{row.baseUrl}</span>
          {!row.enabled && <span className="text-xs text-warning">{flow.statusDisabled}</span>}
        </span>
        <span className="shrink-0 text-xs text-muted-foreground">
          {flow.modelCount(counts.get(row.id) ?? 0)}
        </span>
      </button>
    )
  }
  return (
    <section aria-label={flow.overview} className="@container mb-5">
      <div className="admin-channel-grid grid gap-2 sm:gap-3">
        {tile()}
        {visible.map(tile)}
      </div>
      {connections.length > visible.length && (
        <div className="mt-1 flex justify-end">
          <Button
            size="sm"
            variant="ghost"
            className="text-admin-emphasis"
            onClick={() => setPicker('filter')}
          >
            {flow.moreChannels(connections.length)}
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      )}
      <Dialog.Root
        open={!!picker}
        onOpenChange={(open) => {
          if (!open) close()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="bg-admin-shade z-[100]" />
          <Dialog.Content
            className={Dialog.centeredContentClassName + ' gap-3 p-5'}
            aria-describedby={undefined}
          >
            <header className="flex items-center justify-between">
              <Dialog.Title className="text-base font-semibold">
                {picker === 'add' ? flow.pickChannel : flow.allChannels}
              </Dialog.Title>
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label={messages.closeEditor}>
                  <X className="size-4" />
                </Button>
              </Dialog.Close>
            </header>
            <AdminToolbar className="mb-0">
              <AdminSearch
                aria-label={flow.searchChannel}
                placeholder={flow.channelSearch}
                value={keyword}
                onChange={(e) => setKeyword(e.target.value)}
              />
              <FormSelect aria-label={flow.channelStatus} value={status} onValueChange={setStatus}>
                <option value="">{flow.allStatuses}</option>
                <option value="enabled">{flow.statusEnabled}</option>
                <option value="disabled">{flow.statusDisabled}</option>
              </FormSelect>
            </AdminToolbar>
            <div className="grid max-h-[55dvh] min-h-0 grid-cols-1 gap-2 overflow-auto p-0.5">
              {rows.map(option)}
              {!rows.length && (
                <p role="status" className="py-4 text-center text-muted-foreground">
                  {flow.noMatches}
                </p>
              )}
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </section>
  )
}
