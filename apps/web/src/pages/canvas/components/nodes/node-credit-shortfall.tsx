import { useContext, useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { ArrowUpRight, X, Zap } from 'lucide-react'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
import { getCredits } from '@opengencanvas/client/services/api/credits'
import { ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { billing } from '@/i18n/messages/billing'
import { PersistenceContext, useCanvasEditor } from '../context'
import './node-credit-shortfall.css'

const ticks = 60

function SilverGauge({ label, filled }: { label?: string; filled: number }) {
  return (
    <div className="node-credit-gauge relative flex shrink-0 flex-col items-center justify-center">
      <svg
        aria-hidden="true"
        viewBox="0 0 100 100"
        className="absolute inset-0 size-full text-contrast/20"
        strokeWidth="2.5"
        strokeLinecap="round"
      >
        {Array.from({ length: ticks }, (_, i) => (
          <path
            key={i}
            d={i % 5 ? 'M50 4V11' : 'M50 4V14'}
            transform={`rotate(${-132 + (264 * i) / (ticks - 1)} 50 50)`}
            stroke={
              i < filled
                ? `color-mix(in srgb, var(--color-muted-foreground), var(--color-contrast) ${((i + 1) * 100) / filled}%)`
                : 'currentColor'
            }
          />
        ))}
        {label && <path fill="var(--color-foreground)" d="M52 78 43 89h6l-1 8 9-12h-6Z" />}
      </svg>
      {label ? (
        <>
          <strong className="font-medium" data-long={label.length > 3}>
            {label}
          </strong>
          <span className="text-soft">{billing.availableCredits}</span>
        </>
      ) : (
        <Zap aria-hidden className="size-5 fill-current" />
      )}
    </div>
  )
}

export function NodeCreditShortfall({
  scopeId,
  amount,
  hasHistory,
  onClose,
}: {
  scopeId?: string
  amount?: string
  hasHistory: boolean
  onClose: () => void
}) {
  const editor = useCanvasEditor()
  const userId = useContext(PersistenceContext)?.userId
  const memberId = scopeId?.startsWith('team:') ? userId : ''
  const balance = useQuery(
    {
      queryKey: ['credits', userId, scopeId, false],
      queryFn: ({ signal }) => getCredits(scopeId!, false, signal),
      enabled: !!scopeId && memberId !== undefined,
      retry: false,
      refetchOnMount: 'always',
      refetchOnWindowFocus: 'always',
    },
    editor.queryClient,
  )
  // Use the rejected request's own quote, never a new price for an edited draft.
  const available =
    balance.isError || !balance.isFetchedAfterMount || memberId === undefined
      ? undefined
      : balance.data?.accounts.find((a) => a.scopeId === scopeId && a.memberId === memberId)
          ?.available
  const cost = amount ? BigInt(amount) : 0n
  const value = available === undefined ? undefined : BigInt(available)
  const missing = value !== undefined && cost > value && cost > 0n ? cost - value : undefined
  const filled =
    cost > 0n && value !== undefined && value > 0n ? Number((value * BigInt(ticks)) / cost) : 0
  // Returning from the wallet may resolve the shortfall. Never resubmit automatically.
  const wasShort = useRef(false)
  useEffect(() => {
    if (value === undefined || cost <= 0n) return
    if (value < cost) wasShort.current = true
    else if (wasShort.current) onClose()
  }, [value, cost, onClose])
  const label = available === undefined ? '—' : formatCredits(available)
  const inDial = label.length <= 5
  return (
    <div className="node-credit-shortfall absolute inset-0 text-foreground tabular-nums">
      <div className="node-credit-content flex size-full flex-col items-center justify-center text-center">
        <SilverGauge label={inDial ? label : undefined} filled={filled} />
        <div role="status" className="node-credit-copy">
          <p className="font-semibold">
            {billing.nodeShortfall}
            {missing !== undefined &&
              billing.amountSeparator + billing.missingAmount(formatCredits(String(missing)))}
          </p>
          <p className="text-muted-foreground">
            {!inDial && <span className="block">{billing.availableAmount(label)}</span>}
            {amount && cost > 0n
              ? billing.generationAmount(formatCredits(amount))
              : billing.shortfallRetry}
          </p>
        </div>
        <ButtonLink
          data-canvas-controls
          href="/credits"
          target="_blank"
          rel="noreferrer"
          size="sm"
          variant="outline"
          onClick={(event) => event.stopPropagation()}
          className="nodrag nopan h-[34px] shrink-0 rounded-full border-border-strong bg-contrast/5 px-4 text-sm font-medium hover:bg-contrast/10"
        >
          {billing.wallet}
          <ArrowUpRight aria-hidden className="size-3.5" />
        </ButtonLink>
      </div>
      <IconButton
        data-canvas-controls
        aria-label={billing.closeShortfall}
        className={`nodrag nopan absolute top-2 size-8 text-muted-foreground hover:text-foreground ${hasHistory ? 'left-2' : 'right-2'}`}
        onClick={(event) => {
          event.stopPropagation()
          onClose()
        }}
      >
        <X className="size-3.5" />
      </IconButton>
    </div>
  )
}
