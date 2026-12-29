import { useRef, useState, type FormEvent } from 'react'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { reviewCreditExecution } from '@opengencanvas/client/services/api/credits'
import type { CreditExecution, CreditReviewInput } from '@opengencanvas/client/types/credits'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { cn } from '@opengencanvas/ui/lib/utils'

export function ReviewDialog({
  charge,
  close,
  saved,
}: {
  charge: CreditExecution
  close: () => void
  saved: () => Promise<void>
}) {
  const confirm = useAppConfirmation()
  const [evidence, setEvidence] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [pending, setPending] = useState<CreditReviewInput>()
  const [conflict, setConflict] = useState(false)
  const running = useRef(false)
  async function cancel() {
    if (running.current) return
    if (
      !evidence ||
      conflict ||
      (await confirm(pending ? '保存结果待核对，关闭后请重新载入记录' : '放弃未保存的跟进？'))
    )
      close()
  }
  async function submit(e: FormEvent) {
    e.preventDefault()
    if (running.current) return
    running.current = true
    setBusy(true)
    setError('')
    try {
      if (!conflict) {
        const input = pending ?? {
          version: charge.version,
          requestId: crypto.randomUUID(),
          evidence: evidence.trim(),
        }
        setPending(input)
        await reviewCreditExecution(charge.id, input)
      }
      await saved()
      close()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '跟进保存失败')
      if (cause instanceof APIError && [400, 403, 404, 409, 422].includes(cause.status)) {
        setPending(undefined)
        if (cause.status === 409) setConflict(true)
      }
    } finally {
      running.current = false
      setBusy(false)
    }
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void cancel()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/60" />
        <Dialog.Content
          aria-describedby={undefined}
          className={cn(Dialog.centeredContentClassName, 'p-5 text-sm')}
        >
          <Dialog.Title className="font-semibold">
            {['settled', 'released'].includes(charge.state) ? '成本核对' : '接手跟进'}
          </Dialog.Title>
          <form className="mt-4 grid gap-4" onSubmit={submit}>
            <label className="grid gap-2">
              核对证据
              <Input
                required
                maxLength={200}
                value={evidence}
                title="填写工单编号、账单编号或核对结果，请勿填写密钥"
                disabled={busy || !!pending || conflict}
                onChange={(e) => setEvidence(e.target.value)}
              />
            </label>
            <FormError>{error}</FormError>
            <div className="flex justify-end gap-2">
              <Button variant="ghost" type="button" disabled={busy} onClick={cancel}>
                取消
              </Button>
              <Button type="submit" disabled={busy || !evidence.trim()}>
                {conflict ? '重新载入' : pending ? '重试原请求' : '保存跟进'}
              </Button>
            </div>
          </form>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
