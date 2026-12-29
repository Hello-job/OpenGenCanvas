import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader } from '@/components/ui/table'
import {
  checkProviderAttempts,
  purchaseIssues,
  providerLogStatusLabels,
} from '../../services/accounting'
import { AdminError } from '@/pages/admin/components/request-error'
import { EditorBody, EditorDialog, EditorFooter } from '@/pages/admin/components/editor-dialog'

export function PurchaseIssueList({
  close,
  openOrder,
}: {
  close: () => void
  openOrder: (id: string) => void
}) {
  const [channel, setChannel] = useState('')
  const [state, setState] = useState('')
  const [page, setPage] = useState(0)
  const [selected, setSelected] = useState<string[]>([])
  const cache = useQueryClient()
  const confirm = useAppConfirmation()
  const queryKey = ['purchase-issues', channel, state, page]
  const q = useQuery({
    queryKey,
    retry: false,
    queryFn: ({ signal }) => purchaseIssues(channel, state, page, signal),
  })
  const refresh = useMutation({
    mutationFn: checkProviderAttempts,
    onSuccess: async () => {
      await Promise.all([
        cache.invalidateQueries({ queryKey: ['purchase-issues'] }),
        cache.invalidateQueries({ queryKey: ['order-audit'] }),
      ])
    },
  })
  const selectedHere = (q.data?.items ?? [])
    .filter((row) => row.canRefresh && selected.includes(`${row.orderId}:${row.attempt}`))
    .map((row) => ({ id: row.orderId, attempt: row.attempt }))

  return (
    <EditorDialog title="采购凭证核对" dirty={false} busy={refresh.isPending} close={close}>
      <EditorBody>
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <Input
            aria-label="渠道型号"
            value={channel}
            placeholder="渠道型号"
            onChange={(event) => {
              setPage(0)
              setSelected([])
              setChannel(event.target.value.trim())
            }}
          />
          <FormSelect
            aria-label="凭证状态"
            value={state || 'all'}
            onValueChange={(next) => {
              setState(next === 'all' ? '' : next)
              setPage(0)
              setSelected([])
            }}
          >
            <option value="all">全部</option>
            <option value="missing">缺凭证</option>
            <option value="disputed">金额冲突</option>
          </FormSelect>
          <Button
            disabled={!selectedHere.length || q.isFetching || refresh.isPending}
            onClick={async () => {
              if (await confirm(`补查 ${selectedHere.length} 次派发的上游凭证？`))
                refresh.mutate(selectedHere)
            }}
          >
            补查原回执
          </Button>
        </div>
        <AdminError error={q.error?.message ?? refresh.error?.message ?? ''} />
        {refresh.data && (
          <ul role="status" className="space-y-1 text-sm">
            {refresh.data.items.map((x) => (
              <li key={`${x.id}:${x.attempt}`}>
                {x.id} · 第 {x.attempt} 次 · {providerLogStatusLabels[x.status]}
              </li>
            ))}
          </ul>
        )}
        <Table>
          <TableHeader>
            <tr>
              {['订单', '派发', '渠道型号', '状态'].map((title) => (
                <TableHead key={title}>{title}</TableHead>
              ))}
            </tr>
          </TableHeader>
          <TableBody>
            {q.data?.items.map((x) => (
              <tr key={x.orderId + ':' + x.attempt}>
                <TableCell>
                  {x.canRefresh && (
                    <Checkbox
                      aria-label={`选择订单 ${x.orderId} 第 ${x.attempt} 次派发`}
                      className="mr-2 min-h-8 min-w-8 justify-center"
                      checked={selected.includes(`${x.orderId}:${x.attempt}`)}
                      onCheckedChange={(checked) =>
                        setSelected(
                          checked
                            ? [...selected, `${x.orderId}:${x.attempt}`]
                            : selected.filter((id) => id !== `${x.orderId}:${x.attempt}`),
                        )
                      }
                    />
                  )}
                  <Button variant="ghost" onClick={() => openOrder(x.orderId)}>
                    {x.orderId}
                  </Button>
                </TableCell>
                <TableCell>{x.attempt}</TableCell>
                <TableCell>{x.channelModelId}</TableCell>
                <TableCell>{x.status === 'missing' ? '缺凭证' : '金额冲突'}</TableCell>
              </tr>
            ))}
          </TableBody>
        </Table>
      </EditorBody>
      <EditorFooter>
        <Button
          disabled={!page || q.isFetching || refresh.isPending}
          onClick={() => {
            setPage(page - 1)
            setSelected([])
          }}
        >
          上一页
        </Button>
        <Button
          disabled={!q.data?.hasMore || q.isFetching || refresh.isPending}
          onClick={() => {
            setPage(page + 1)
            setSelected([])
          }}
        >
          下一页
        </Button>
      </EditorFooter>
    </EditorDialog>
  )
}
