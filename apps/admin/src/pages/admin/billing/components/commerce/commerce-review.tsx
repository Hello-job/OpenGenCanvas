import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import {
  commerce,
  paymentLabels,
  yuan,
  type PaymentOrder,
  type Report,
} from '@opengencanvas/client/services/api/commerce'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import {
  EditorDialog,
  EditorBody,
  EditorFooter,
  EditorCancel,
} from '@/pages/admin/components/editor-dialog'

type Run = (fn: () => Promise<void>) => Promise<void>
type Common = { busy: boolean; error: string; close: () => void; run: Run }
export function OrderHistory({
  order,
  userId,
  busy,
  error,
  close,
  run,
}: Common & { order: PaymentOrder; userId: string }) {
  const [note, setNote] = useState('')
  const confirm = useAppConfirmation()
  const history = useQuery({
    queryKey: ['payment-history', userId, order.id],
    queryFn: () => commerce.history(order.id),
    retry: false,
  })
  return (
    <EditorDialog title="订单处理记录" dirty={!!note} busy={busy} close={close} size="md">
      <EditorBody className="space-y-3">
        <div>
          {order.id} · {paymentLabels[order.status]}
        </div>
        {history.data?.map((e) => (
          <div key={e.id} className="border-t border-admin-line pt-2 break-all">
            {new Date(e.createdAt).toLocaleString()} · {paymentLabels[e.kind] ?? e.kind} {e.actorId}
            <div>{e.note}</div>
          </div>
        ))}
        {order.refundId && (
          <label>
            商户核对凭证
            <Input
              maxLength={200}
              value={note}
              disabled={busy}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
        )}
        <FormError>{error || history.error?.message}</FormError>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {order.refundId && (
          <Button
            disabled={!note.trim() || busy || !history.data || history.isError}
            onClick={() =>
              void run(async () => {
                const refundId = order.refundId
                if (
                  !refundId ||
                  !(await confirm('核查退款状态，并在渠道确认无记录后按原退款号再次提交？'))
                )
                  return
                try {
                  await commerce.recover(order.id, {
                    requestId: crypto.randomUUID(),
                    refundId,
                    evidence: note.trim(),
                  })
                  close()
                } finally {
                  await history.refetch()
                }
              })
            }
          >
            核查并恢复原退款
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}

export function ReportDetails({ report, busy, error, close, run }: Common & { report: Report }) {
  const [item, setItem] = useState<number | null>(null)
  const [note, setNote] = useState('')
  return (
    <EditorDialog title={report.day + ' 对账明细'} dirty={!!note} busy={busy} close={close}>
      <EditorBody className="space-y-3">
        {report.repairs?.map((r, i) => (
          <div key={r + i}>{r}</div>
        ))}
        {report.differences.map(({ side, line, reason }, i) => (
          <div
            key={[line.order, line.kind, side, i].join('-')}
            className="space-y-2 border-t border-admin-line pt-2"
          >
            <div>
              {side === 'local' ? '本地' : '渠道'} · {line.kind === 'paid' ? '支付' : '退款'} ·{' '}
              {yuan(line.fen)} · {paymentLabels[reason ?? ''] ?? '待核对'}
            </div>
            <div className="break-all">
              商户单号 {line.order} · 交易号 {line.trade}
            </div>
            {report.notes
              ?.filter((n) => n.item === i)
              .map((n) => (
                <div key={n.id}>
                  {new Date(n.createdAt).toLocaleString()} · {n.actorId} · {n.evidence}
                </div>
              ))}
            {item === i ? (
              <Input
                aria-label="对账凭证"
                maxLength={200}
                disabled={busy}
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            ) : (
              <Button variant="ghost" disabled={busy || !!note} onClick={() => setItem(i)}>
                跟进
              </Button>
            )}
          </div>
        ))}
        <FormError>{error}</FormError>
      </EditorBody>
      <EditorFooter>
        <EditorCancel disabled={busy} />
        {item !== null && (
          <Button
            disabled={busy || !note.trim()}
            onClick={() =>
              void run(async () => {
                await commerce.note(report.id, {
                  item,
                  requestId: crypto.randomUUID(),
                  evidence: note.trim(),
                })
                close()
              })
            }
          >
            保存记录
          </Button>
        )}
      </EditorFooter>
    </EditorDialog>
  )
}
