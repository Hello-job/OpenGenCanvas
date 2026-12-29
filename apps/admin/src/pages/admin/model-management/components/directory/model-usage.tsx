import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { AdminError } from '@/pages/admin/components/request-error'
import { listModelUsage } from '../../services/model-admin'
import type { ModelAdminScope, Published } from '../../types'

export function ModelUsage({ scope, model }: { scope: ModelAdminScope; model: Published }) {
  const [open, setOpen] = useState(false)
  const query = useQuery({
    queryKey: ['model-usage', scope, model.id],
    queryFn: ({ signal }) => listModelUsage(scope, model.id, signal),
    enabled: open,
    retry: false,
  })
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <Button variant="ghost" size="sm" aria-label={`${model.name} 适用入口`}>
          适用入口
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          align="end"
          sideOffset={6}
          aria-label="适用入口"
          className="z-50 w-48 border border-border bg-popover p-3 text-sm shadow-dropdown"
        >
          {query.isPending ? (
            <span role="status">正在载入…</span>
          ) : query.isError ? (
            <AdminError error={query.error.message} retry={() => void query.refetch()} />
          ) : (
            <dl className="grid grid-cols-[1fr_auto] gap-2">
              {query.data.map(({ label, available, unavailable }) => (
                <div className="contents" key={label}>
                  <dt>{label}</dt>
                  <dd className="m-0 text-muted-foreground">
                    {available ? '可用' : (unavailable ?? '不可用')}
                  </dd>
                </div>
              ))}
            </dl>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
