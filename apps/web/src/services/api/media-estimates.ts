import { estimateCredits } from '@opengencanvas/client/services/api/credits'
import type { CreditEstimate, CreditEstimateInput } from '@opengencanvas/client/types/credits'

// Each slot can land on a different channel, including a mix of fixed and metered tariffs.
export function combineEstimates(items: CreditEstimate[]): CreditEstimate {
  if (!items.length) throw new Error('缺少生成项')
  if (items.length === 1) return items[0]
  const reserveOnly = items.some((v) => v.reserveOnly)
  const sum = (hold: boolean) =>
    items
      .reduce((total, v) => total + BigInt(hold ? (v.reserve ?? v.amount) : v.amount), 0n)
      .toString()
  return {
    amount: sum(reserveOnly),
    imageTierEstimate:
      !reserveOnly && items.every((v) => v.imageTierEstimate !== undefined)
        ? items.reduce((total, v) => total + BigInt(v.imageTierEstimate!), 0n).toString()
        : undefined,
    reserve: reserveOnly || items.some((v) => v.reserve !== undefined) ? sum(true) : undefined,
    reserveOnly,
    estimated: items.some((v) => v.estimated || v.imageOutput !== undefined),
  }
}

export async function estimateOutputs(
  input: CreditEstimateInput,
  count: number,
  signal: AbortSignal,
) {
  if (count === 1) return estimateCredits(input, signal)
  return combineEstimates(
    await Promise.all(
      Array.from({ length: count }, (_, batchIndex) =>
        estimateCredits({ ...input, batchIndex }, signal),
      ),
    ),
  )
}
