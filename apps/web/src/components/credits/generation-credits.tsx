import { Zap } from 'lucide-react'
import { billing } from '@/i18n/messages/billing'

export function GenerationCredits({
  amount,
  description,
}: {
  amount: string
  description?: string
}) {
  return (
    <span
      role="status"
      aria-label={description || (amount ? billing.creditAmount(amount) : undefined)}
      className={
        amount
          ? 'inline-flex shrink-0 items-center gap-1 text-sm text-muted-foreground tabular-nums'
          : 'sr-only'
      }
    >
      {amount && <Zap aria-hidden="true" strokeWidth={1.25} className="size-3.5 fill-current" />}
      {amount}
    </span>
  )
}
