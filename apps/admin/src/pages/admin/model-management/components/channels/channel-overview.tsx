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
  const visible = connections.slice(0, 3)
  if (selected && !visible.includes(selected)) visible[2] = selected
  function close() {
    setPicker(null)
    setKeyword('')
    setStatus('')
  }
  function tile(row: Connection, inDialog = false) {
    const plugin = plugins.get(row.baseUrl)
    const current = selected?.id === row.id
    const requests = health.data?.get(row.id)?.requests24h
    return (
      <button
        type="button"
        key={row.id}
        aria-pressed={current}
        className="rounded-admin-tile aria-pressed:border-admin-outline aria-pressed:bg-admin-tint/60 flex min-h-[62px] min-w-0 items-center gap-2.5 border border-line bg-panel px-3 py-2 text-start shadow-control hover:border-border-strong hover:bg-accent"
        onClick={() => {
          onSelect(!inDialog && current ? undefined : row.id)
          if (inDialog) close()
        }}
      >
        {plugin || row.provider === 'openai-compatible' ? (
          <RelayIcon plugin={plugin} name={row.name} />
        ) : (
          <ProviderIcon provider={row.provider} className="size-6 rounded-md text-soft" />
        )}
        <span className="min-w-0 flex-1">
          <span className="block truncate font-medium" title={row.name}>
            {row.name}
          </span>
          <span className="mt-0.5 block truncate text-[11px] text-muted-foreground">
            {inDialog
              ? row.baseUrl
              : requests === undefined || health.isError
                ? flow.notAvailable
                : flow.calls(requests)}
          </span>
        </span>
        {!row.enabled && <span className="text-xs text-warning">{flow.statusDisabled}</span>}
        {current && !inDialog ? (
          <Check aria-hidden className="text-admin-emphasis size-4 shrink-0" />
        ) : (
          <span className="shrink-0 text-xs text-muted-foreground">
            {flow.modelCount(counts.get(row.id) ?? 0)}
          </span>
        )}
      </button>
    )
  }
  return (
    <section
      aria-label={flow.overview}
      className="-mx-(--admin-gutter) -mt-3 mb-3 border-b border-line px-(--admin-gutter) pt-2 pb-3.5"
    >
      <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs">
        <h2 className="font-medium text-soft">{flow.overview}</h2>
        <span className="text-muted-foreground">{flow.recent}</span>
        <div className="ms-auto flex items-center gap-1">
          {selected && (
            <Button
              size="sm"
              variant="ghost"
              className="text-admin-emphasis h-7 px-1.5 text-xs"
              onClick={() => onSelect()}
            >
              {flow.clearChannel}
              <X className="size-3" />
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="h-7 px-1.5 text-xs text-foreground"
            onClick={() => setPicker('filter')}
          >
            {flow.allChannels}
            <ChevronRight className="size-3.5" />
          </Button>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-1.5 sm:gap-2.5 max-sm:[&>button]:flex-col max-sm:[&>button]:items-start max-sm:[&>button]:gap-1 max-sm:[&>button]:px-2 max-sm:[&>button>span]:max-w-full">
        {visible.map((row) => tile(row))}
      </div>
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
              {rows.map((row) => tile(row, true))}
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
