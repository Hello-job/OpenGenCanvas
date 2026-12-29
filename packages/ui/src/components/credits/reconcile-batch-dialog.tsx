import { useRef, useState, type FormEvent } from 'react'
import { formatCredits, parseCredits } from '@opengencanvas/client/lib/credits/amount'
import { reconcileCreditExecutionBatch } from '@opengencanvas/client/services/api/credits'
import type {
  CreditExecution,
  CreditReconcileBatch as Batch,
  CreditReconcileBatchResult as Result,
} from '@opengencanvas/client/types/credits'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { Input } from '@opengencanvas/ui/components/ui/input'

const itemErrors: Record<NonNullable<Result['error']>, string> = {
  conflict: '订单已更新',
  invalid: '金额或凭证无效',
  not_found: '订单不存在',
  unavailable: '暂时无法处理',
}

export function ReconcileBatchDialog({
  charges,
  close,
  saved,
}: {
  charges: CreditExecution[]
  close: () => void
  saved: () => Promise<void>
}) {
  const [reason, setReason] = useState('')
  const [outcome, setOutcome] = useState<'released' | 'settled'>('released')
  const [amounts, setAmounts] = useState<Record<string, string>>({})
  const [body, setBody] = useState<Batch>()
  const [results, setResults] = useState<Result[]>([])
  const [committed, setCommitted] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const running = useRef(false)
  const [sent, setSent] = useState(false)
  const locked = busy || (sent && !committed)

  function clearPreview() {
    setBody(undefined)
    setResults([])
  }

  function prepare(): Batch {
    const items = charges.map((charge) => {
      const consumed =
        outcome === 'settled' && charge.pricingStatus === 'metered'
          ? parseCredits(amounts[charge.id] ?? '')
          : undefined
      return {
        id: charge.id,
        version: charge.version,
        reason: reason.trim(),
        requestId: crypto.randomUUID(),
        outcome,
        consumed,
      }
    })
    return { preview: true, items }
  }

  async function submit(event: FormEvent) {
    event.preventDefault()
    if (running.current || committed) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      if (!body) {
        const candidate = prepare()
        const response = await reconcileCreditExecutionBatch(candidate)
        setResults(response.items)
        const eligible = new Set(
          response.items.filter((item) => !item.error).map((item) => item.id),
        )
        if (eligible.size) {
          setBody({
            preview: false,
            items: candidate.items.filter((item) => eligible.has(item.id)),
          })
        }
      } else {
        setSent(true)
        const response = await reconcileCreditExecutionBatch(body)
        const included = new Set(body.items.map((item) => item.id))
        setResults((rows) => [...rows.filter((row) => !included.has(row.id)), ...response.items])
        setCommitted(true)
        await saved()
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '核对失败')
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return (
    <Dialog.Root open onOpenChange={(open) => !open && !locked && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content aria-describedby={undefined} className={Dialog.centeredContentClassName}>
          <form method="post" onSubmit={(event) => void submit(event)} className="grid gap-4 p-5">
            <Dialog.Title className="font-semibold">批量核对</Dialog.Title>
            <FormError>{error}</FormError>
            <fieldset disabled={busy || !!body || committed} className="grid gap-3">
              <div className="flex gap-2">
                <Button
                  type="button"
                  variant={outcome === 'released' ? 'secondary' : 'ghost'}
                  aria-pressed={outcome === 'released'}
                  onClick={() => setOutcome('released')}
                >
                  确认未计费
                </Button>
                <Button
                  type="button"
                  variant={outcome === 'settled' ? 'secondary' : 'ghost'}
                  aria-pressed={outcome === 'settled'}
                  onClick={() => setOutcome('settled')}
                >
                  确认结算
                </Button>
              </div>
              <label className="grid gap-1">
                核对凭证
                <Input
                  required
                  maxLength={200}
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                />
              </label>
            </fieldset>
            <div className="max-h-60 overflow-auto">
              {charges.map((charge) => {
                const result = results.find((item) => item.id === charge.id)
                const text = result?.error
                  ? itemErrors[result.error]
                  : result?.consumed === undefined
                    ? ''
                    : formatCredits(result.consumed)
                return (
                  <div key={charge.id} className="grid gap-1 border-b border-line py-2">
                    <span>
                      {charge.modelName} · {charge.id}
                    </span>
                    {outcome === 'settled' && charge.pricingStatus === 'metered' && !body && (
                      <Input
                        aria-label={`结算积分 ${charge.id}`}
                        inputMode="decimal"
                        required
                        disabled={busy}
                        value={amounts[charge.id] ?? ''}
                        onChange={(event) =>
                          setAmounts({ ...amounts, [charge.id]: event.target.value })
                        }
                      />
                    )}
                    {text && <span role="status">{text}</span>}
                  </div>
                )
              })}
            </div>
            <div className="flex justify-end gap-2">
              <Button type="button" variant="ghost" disabled={locked} onClick={close}>
                {committed ? '关闭' : '取消'}
              </Button>
              {!committed && body && !sent && (
                <Button type="button" variant="ghost" disabled={busy} onClick={clearPreview}>
                  返回修改
                </Button>
              )}
              {!committed && (
                <Button type="submit" disabled={busy || !reason.trim()}>
                  {sent ? '重试原请求' : body ? `确认处理 ${body.items.length} 笔` : '预览'}
                </Button>
              )}
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
