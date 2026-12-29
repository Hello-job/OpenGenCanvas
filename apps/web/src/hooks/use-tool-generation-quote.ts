import { useEffect, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { estimateOutputs } from '@/services/api/media-estimates'
import type { estimateCredits } from '@opengencanvas/client/services/api/credits'
import { deferredQuoteLabel } from '@opengencanvas/client/lib/credits/execution'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'
export function useToolGenerationQuote(
  userId: string,
  quoteInput: Parameters<typeof estimateCredits>[0] | undefined,
  enabled: boolean,
  count = 1,
) {
  const [settledQuoteInput, setSettledQuoteInput] = useState(quoteInput)
  useEffect(() => {
    const timer = setTimeout(() => setSettledQuoteInput(quoteInput), 400)
    return () => clearTimeout(timer)
  }, [quoteInput])
  const quoteEnabled = enabled && !!settledQuoteInput && settledQuoteInput === quoteInput
  const quote = useQuery({
    queryKey: ['video-tool-quote', userId, settledQuoteInput, count],
    queryFn: ({ signal }) => estimateOutputs(settledQuoteInput!, count, signal),
    enabled: quoteEnabled,
    retry: false,
    staleTime: 30000,
  })
  const deferredCost = quoteEnabled ? deferredQuoteLabel(quote.error) : ''
  const estimate = quoteEnabled && quote.data
  const total = formatCredits
  const price = estimate
    ? estimate.reserveOnly
      ? `预占 ${total(estimate.amount)} 积分`
      : `${estimate.estimated ? '预估 ' : ''}${total(estimate.amount)} 积分${estimate.reserve ? ` · 预占 ${total(estimate.reserve)} 积分` : ''}`
    : deferredCost || (quoteEnabled ? (quote.isError ? '估价失败' : '正在估价…') : '')
  const cost = estimate && count > 1 ? count + ' 项合计 ' + price : price
  return {
    quoteEnabled,
    quote,
    deferredCost,
    cost,
    estimatedCredits: estimate ? total(estimate.reserve ?? estimate.amount) : '',
  }
}
