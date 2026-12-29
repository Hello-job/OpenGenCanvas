import type { CreditExecution, CreditStatement } from '@opengencanvas/client/types/credits'
import { creditKinds, formatCredits } from './amount'

export function orderTotals(order: CreditExecution) {
  // A finished root already includes model calls. During a pay-per-use turn
  // individual settled calls have already debited the wallet.
  const items = [
    order,
    ...(order.details ?? []).filter(
      (c) =>
        c.mode === order.mode &&
        (c.kind !== 'agent_model' ||
          (order.payPerUse && order.state !== 'settled' && c.state === 'settled')),
    ),
  ]
  let held = 0n,
    spent = 0n
  let unknown = false,
    pending = false,
    priced = false
  for (const item of items) {
    unknown ||= item.state === 'uncertain'
    pending ||= item.state === 'reserved'
    if (item.state === 'settled' && item.consumed != null) {
      spent += BigInt(item.consumed)
      priced = true
    }
    if (!item.payPerUse && (item.state === 'reserved' || item.state === 'uncertain'))
      held += BigInt(item.heldAmount ?? item.amount ?? '0')
  }
  return { held: String(held), spent: String(spent), unknown, pending, priced }
}

export function summarizeEntries(op: CreditStatement) {
  const sums = new Map<string, { available: bigint; reserved: bigint }>()
  for (const entry of op.entries) {
    const current = sums.get(entry.accountId) ?? { available: 0n, reserved: 0n }
    current.available += BigInt(entry.availableDelta)
    current.reserved += BigInt(entry.reservedDelta)
    sums.set(entry.accountId, current)
  }
  return Array.from(sums, ([id, { available, reserved }]) => {
    let title = creditKinds[op.kind]
    if (op.kind === 'settle') {
      if (reserved === 0n && available > 0n) title = '释放到账'
      else if (sums.size > 1) title = '冻结结转'
      else
        title =
          '实扣 ' +
          formatCredits(String(-reserved - available)) +
          ' 积分' +
          (available > 0n ? ' · 释放 ' + formatCredits(String(available)) : '')
    }
    return { id, title, available: String(available), reserved: String(reserved) }
  })
}
