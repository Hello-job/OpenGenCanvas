import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { modelFlow as flow } from '@/i18n/messages/model-flow'
import { TableCell } from '@/components/ui/table'
import type { useRouteHealth } from '../../hooks/use-route-health'
import { RouteHealth } from '../channels/route-health'

export function ModelTraffic({
  health,
  id,
  name,
  peak,
}: {
  health: ReturnType<typeof useRouteHealth>
  id: string
  name: string
  peak: number
}) {
  const row = health.isError ? undefined : health.data?.get(id)
  return (
    <>
      <TableCell>
        {row ? (
          <Popover.Root>
            <Popover.Trigger asChild>
              <button
                type="button"
                className="hover:text-admin-emphasis inline-flex min-h-8 items-center gap-2 rounded-control font-medium text-foreground"
                aria-label={flow.healthDetails(name)}
              >
                {row.requests24h.toLocaleString('zh-CN')}
                <span
                  aria-hidden
                  className="bg-admin-track h-[5px] w-12 overflow-hidden rounded-sm max-sm:hidden"
                >
                  <span
                    className="bg-admin-violet/80 block h-full rounded-sm"
                    style={{ width: `${(100 * row.requests24h) / peak}%` }}
                  />
                </span>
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
      <TableCell>
        {row && row.known24h > 0 ? `${((100 * row.succeeded24h) / row.known24h).toFixed(1)}%` : '—'}
      </TableCell>
    </>
  )
}
