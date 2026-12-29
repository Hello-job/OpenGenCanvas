import { formatCredits as amount, creditKinds } from '@opengencanvas/client/lib/credits/amount'
import { orderTotals, summarizeEntries } from '@opengencanvas/client/lib/credits/wallet'
import { executionActions, executionStates } from '@opengencanvas/client/lib/credits/execution'
import type { CreditStatement, CreditExecution } from '@opengencanvas/client/types/credits'
import { walletCopy } from '../../i18n/messages/billing'

const date = (value: string) => new Date(value).toLocaleString()
const signed = (value: string) => (BigInt(value) > 0n ? '+' : '') + amount(value)
function unitLabel(order: CreditExecution) {
  const label = order.pricingUnit && walletCopy.units[order.pricingUnit]
  return label ? ' · ' + label : ''
}
function receipt(row: CreditExecution) {
  if (row.mode === 'legacy_exempt') return '历史豁免'
  const total = orderTotals(row)
  if (row.mode === 'shadow')
    return '仅试算 · 不扣积分' + (total.priced ? ' · ' + amount(total.spent) + ' 积分' : '')
  return (
    [
      total.unknown ? '费用待确认' : '',
      total.priced ? '实扣 ' + amount(total.spent) + ' 积分' : '',
      total.pending && row.payPerUse ? walletCopy.payPerUse : '',
      total.held !== '0' ? '当前冻结 ' + amount(total.held) + ' 积分' : '',
    ]
      .filter(Boolean)
      .join(' · ') || executionStates[row.state]
  )
}
export function UserOrders({ items }: { items: CreditExecution[] }) {
  return (
    <ul aria-label="生成计费" className="divide-y divide-line text-sm tabular-nums">
      {items.map((row) => (
        <li key={row.id} className="py-3">
          <details>
            <summary className="cursor-pointer">
              <span className="inline-flex w-[calc(100%-1.5rem)] flex-wrap justify-between gap-x-4 gap-y-1 align-top">
                <span className="min-w-0 wrap-anywhere">
                  {row.isBudget ? 'Agent 对话 · ' : ''}
                  {row.modelName}
                  {!row.isBudget && unitLabel(row)}
                </span>
                <strong className="font-medium">{receipt(row)}</strong>
              </span>
              <span className="mt-1 block pl-5 text-xs text-muted-foreground">
                {date(row.createdAt)} · {row.scopeId.startsWith('team:') ? '团队钱包' : '个人空间'}{' '}
                ·{' '}
                {row.state === 'uncertain'
                  ? '处理中'
                  : row.payPerUse && row.state === 'reserved'
                    ? walletCopy.inProgress
                    : executionStates[row.state]}
              </span>
            </summary>
            <div className="mt-3 grid gap-2 border-l border-line pl-5 wrap-anywhere text-muted-foreground">
              {row.mode === 'enforced' && (
                <p>
                  {row.payPerUse
                    ? walletCopy.payPerUse
                    : row.amount != null && <>原预占 {amount(row.amount)} 积分 </>}
                  {row.releasedAmount != null && <> · 结算释放 {amount(row.releasedAmount)} 积分</>}
                  {row.runLimit && <> · 整轮上限 {amount(row.runLimit)} 积分</>}
                </p>
              )}
              {row.details?.map((d) => (
                <div key={d.id}>
                  {executionActions[d.action] ?? d.action} · {d.modelName}
                  {unitLabel(d)} ·{' '}
                  {d.kind === 'agent_model'
                    ? d.consumed != null
                      ? '已计入推理合计 ' + amount(d.consumed) + ' 积分'
                      : d.payPerUse && d.state === 'reserved'
                        ? walletCopy.inProgress
                        : executionStates[d.state]
                    : receipt(d)}
                  {d.kind !== 'agent_model' && d.releasedAmount != null && (
                    <> · 释放 {amount(d.releasedAmount)} 积分</>
                  )}
                  {!d.tokenUsage && d.kind === 'agent_model' && d.state === 'settled' && (
                    <div className="text-xs">{walletCopy.missingTokens}</div>
                  )}
                  {d.tokenUsage && (
                    <>
                      {' '}
                      · 输入 {d.tokenUsage.input ?? '未知'} / 输出 {d.tokenUsage.output ?? '未知'}{' '}
                      Token
                    </>
                  )}
                  <div className="text-xs select-all">{d.businessId}</div>
                </div>
              ))}
              {row.agentSessionId && (
                <a
                  className="w-fit underline underline-offset-4"
                  href={
                    row.agentCanvasId
                      ? '/canvas/' +
                        encodeURIComponent(row.agentCanvasId) +
                        '?agentSession=' +
                        encodeURIComponent(row.agentSessionId)
                      : '/agent?session=' + encodeURIComponent(row.agentSessionId)
                  }
                >
                  {walletCopy.session}
                </a>
              )}
              <p>
                任务 <span className="select-all">{row.businessId}</span>
              </p>
              <p>
                账单 <span className="select-all">{row.id}</span>
              </p>
            </div>
          </details>
        </li>
      ))}
    </ul>
  )
}
export function WalletEntries({
  items,
  name,
}: {
  items: CreditStatement[]
  name: (id: string) => string
}) {
  if (!items.length) return <p className="py-6 text-sm text-muted-foreground">{walletCopy.empty}</p>
  return (
    <ul className="mt-5 divide-y divide-line text-sm tabular-nums" aria-label="额度流水">
      {items.map((op) => (
        <li key={op.id} className="py-3">
          <details>
            <summary className="cursor-pointer">
              <span className="inline-grid w-[calc(100%-1.5rem)] gap-1 align-top">
                {!op.entries.length && creditKinds[op.kind]}
                {summarizeEntries(op).map((row) => (
                  <span
                    className="flex flex-wrap justify-between gap-x-4 gap-y-1 wrap-anywhere"
                    key={row.id}
                  >
                    <span>
                      {row.title} · {name(row.id)}
                    </span>
                    <span>
                      可用 {signed(row.available)} · 冻结 {signed(row.reserved)}
                    </span>
                  </span>
                ))}
                <span className="text-xs text-muted-foreground">
                  {date(op.createdAt)} · {op.reason}
                </span>
              </span>
            </summary>
            <div className="mt-2 grid gap-1 pl-5 text-xs wrap-anywhere text-muted-foreground">
              {op.entries.map((e) => (
                <div key={e.id}>
                  {name(e.accountId)} · 可用 {signed(e.availableDelta)} · 冻结{' '}
                  {signed(e.reservedDelta)}
                </div>
              ))}
              <span className="select-all">{op.requestId}</span>
            </div>
          </details>
        </li>
      ))}
    </ul>
  )
}
