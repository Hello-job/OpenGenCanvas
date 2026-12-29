import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { TableCell } from '@/components/ui/table'
import type { useRouteHealth } from '../../hooks/use-route-health'
import { RouteHealth } from '../channels/route-health'

export function ModelTraffic({
  health,
  id,
  name,
}: {
  health: ReturnType<typeof useRouteHealth>
  id: string
  name: string
}) {
  const row = health.isError ? undefined : health.data?.get(id)
  return (
    <>
      <TableCell className="admin-model-calls">
        <span className="hidden text-muted-foreground">{flow.requests} </span>
        {row ? (
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="hover:text-admin-emphasis inline-flex min-h-8 items-center gap-2 rounded-control text-soft"
                aria-label={flow.healthDetails(name)}
              >
                {row.requests24h.toLocaleString('zh-CN')}
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                cornerRadius="menu"
                sideOffset={6}
                className="z-50 max-w-xs border border-border bg-popover p-3 shadow-dropdown"
              >
                <h3 className="mb-1 font-medium">{flow.dispatch}</h3>
                <RouteHealth health={health} id={id} />
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        ) : (
          '—'
        )}
        {row?.block && <small className="text-warning!">{flow.paused}</small>}
        {!!row?.uncertain && (
          <small className="text-warning!">{flow.uncertain(row.uncertain)}</small>
        )}
      </TableCell>
      <TableCell className="admin-model-rate">
        <span className="hidden text-muted-foreground">{flow.successRate} </span>
        {row && row.known24h > 0
          ? `${((100 * row.succeeded24h) / row.known24h).toLocaleString('zh-CN', { maximumFractionDigits: 1 })}%`
          : '—'}
      </TableCell>
    </>
  )
}
