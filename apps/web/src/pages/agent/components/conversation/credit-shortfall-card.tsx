import { ArrowUpRight, Zap } from 'lucide-react'
import type { ReactNode } from 'react'
import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { billing } from '@/i18n/messages/billing'

const tickCount = 60
const unit = 1_000_000n
const wholeCredits = new Intl.NumberFormat('zh-CN')

function BalanceGauge({ balance, filled }: { balance?: string; filled: number }) {
  return (
    <div className="relative flex size-16 shrink-0 flex-col items-center justify-center @min-[310px]:size-20 @min-[390px]:size-[102px]">
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full text-contrast/20"
        strokeLinecap="round"
        strokeWidth="2.45"
      >
        {Array.from({ length: tickCount }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? 'M50 3V10' : 'M50 3V13'}
            transform={`rotate(${-132 + (264 * i) / (tickCount - 1)} 50 50)`}
            stroke={
              i < filled
                ? `color-mix(in srgb, var(--color-muted-foreground), var(--color-contrast) ${((i + 1) * 100) / filled}%)`
                : 'currentColor'
            }
          />
        ))}
        {balance && <path d="M52 82 44 91h5l-1 6 8-9h-5Z" className="fill-foreground" />}
      </svg>
      {balance ? (
        <>
          <span
            className={cn(
              'leading-tight font-medium',
              balance.length <= 3
                ? 'text-lg @min-[310px]:text-2xl @min-[390px]:text-[27px]'
                : 'text-xs @min-[310px]:text-sm @min-[390px]:text-lg',
            )}
          >
            {balance}
          </span>
          <span className="text-xs text-soft">{billing.available}</span>
        </>
      ) : (
        <Zap aria-hidden="true" className="size-5 fill-current" />
      )}
    </div>
  )
}

export function CreditShortfallCard({
  estimate,
  children,
}: {
  estimate?: { amount: string; available: string }
  children?: ReactNode
}) {
  const amount = BigInt(estimate?.amount ?? 0)
  const available = BigInt(estimate?.available ?? 0)
  // Keep the gauge exact. Show only spendable whole credits and round the top-up up.
  const label = !estimate
    ? '—'
    : available > 0n && available < unit
      ? billing.belowOneCredit
      : wholeCredits.format(available / unit)
  const missing = amount - available
  const detail =
    !estimate || available === 0n
      ? billing.shortfallRetry
      : missing < unit
        ? billing.shortfallBelowOne
        : billing.missingAmount(wholeCredits.format((missing + unit - 1n) / unit))
  const filled = amount > 0n ? Number((available * BigInt(tickCount)) / amount) : 0
  return (
    <div
      data-slot="credit-shortfall-card"
      className="@container max-w-[460px] text-sm tabular-nums"
    >
      <div className="flex items-center gap-3 rounded-[var(--radius-content)] border border-border bg-card bg-credit-shortfall p-3 text-foreground @min-[310px]:gap-4 @min-[310px]:p-4 @min-[390px]:gap-5 @min-[390px]:px-[18px] @min-[390px]:py-5">
        <BalanceGauge balance={label.length <= 7 ? label : undefined} filled={filled} />
        <div className="min-w-0">
          <div role="status">
            <p className="leading-[22px] font-semibold">
              {estimate ? billing.shortfallTitle : billing.nodeShortfall}
            </p>
            <p className="mt-1.5 leading-[22px] text-muted-foreground">{detail}</p>
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-1 @min-[390px]:mt-5 @min-[390px]:gap-2">
            <ButtonLink
              href="/credits"
              target="_blank"
              rel="noreferrer"
              size="sm"
              variant="outline"
              className="h-[34px] rounded-[var(--radius-action)] bg-contrast/5 px-2 font-medium @min-[390px]:px-3.5"
            >
              {billing.wallet}
              <ArrowUpRight aria-hidden="true" className="hidden size-3.5 @min-[310px]:block" />
            </ButtonLink>
            {children}
          </div>
        </div>
      </div>
    </div>
  )
}
