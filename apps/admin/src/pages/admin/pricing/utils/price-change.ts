import type { CreditPriceRule } from '@opengencanvas/client/types/credits'

function comparable(rule: CreditPriceRule) {
  const { unit, action, when, items } = rule
  return JSON.stringify([
    unit,
    action,
    Object.entries(when).sort(([a], [b]) => a.localeCompare(b)),
    items?.map((i) => [i.name, i.meter, i.included, i.minOutputSeconds]),
  ])
}
// Compare only like-for-like published rates, independently of total usage.
export function priceChange(pairs: { before?: CreditPriceRule[]; after: CreditPriceRule[] }[]) {
  let max = 0n,
    comparableRates = 0,
    added = 0,
    other = 0
  for (const { before, after } of pairs) {
    if (!before) {
      added++
      continue
    }
    for (const next of after) {
      const prior = before.find((r) => comparable(r) === comparable(next))
      if (!prior || prior.settlement || next.settlement) {
        other++
        continue
      }
      const amounts = (r: CreditPriceRule) =>
        r.items?.length
          ? r.items.map((i) => i.saleRate)
          : r.tokens
            ? [r.tokens.input, r.tokens.output, r.tokens.cachedInput ?? r.tokens.input]
            : [r.rate, r.referenceImageRate]
      const old = amounts(prior)
      amounts(next).forEach((v, i) => {
        const previous = old[i]
        if (!v && !previous) return
        if (!v || !previous || BigInt(previous) === 0n) {
          other++
          return
        }
        comparableRates++
        const diff = BigInt(v) - BigInt(previous)
        if (diff > 0n) {
          const increase = (diff * 10000n + BigInt(previous) - 1n) / BigInt(previous)
          if (increase > max) max = increase
        }
      })
    }
  }
  return {
    added,
    other,
    comparableRates,
    maximum: comparableRates
      ? String(max / 100n) + '.' + String(max % 100n).padStart(2, '0') + '%'
      : '—',
  }
}
