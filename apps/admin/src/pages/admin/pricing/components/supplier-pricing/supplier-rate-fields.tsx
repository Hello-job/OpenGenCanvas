import { Fragment } from 'react'
import {
  denominators,
  tokenRates,
  MoneyRateSummary,
} from '@/pages/admin/metering/components/money-rate-fields'
import { meterMessages } from '@/i18n/messages/metering'
import { chargeMeterLabels } from '@/pages/admin/metering/utils/price-units'
import type { components } from '@opengencanvas/contracts'

import { FormSelect } from '@/components/ui/form-select'
import { formatCredits } from '@opengencanvas/client/lib/credits/amount'

import type { CreditPriceRule } from '@opengencanvas/client/types/credits'

export type PriceCurrency = NonNullable<components['schemas']['CreditCostPolicy']['priceCurrency']>
export const priceCurrencyLabels: Record<PriceCurrency, string> = {
  credits: '积分',
  CNY: '人民币（CNY）',
  USD: '美元（USD）',
}
export function PriceCurrencyField({
  value,
  onChange,
}: {
  value: PriceCurrency
  onChange: (value: PriceCurrency) => void
}) {
  return (
    <label className="grid gap-2">
      计价货币
      <FormSelect
        aria-label="计价货币"
        value={value}
        onValueChange={(next) => onChange(next as PriceCurrency)}
      >
        {Object.entries(priceCurrencyLabels).map(([currency, label]) => (
          <option key={currency} value={currency}>
            {label}
          </option>
        ))}
      </FormSelect>
    </label>
  )
}

export function PriceFormula({ formula, currency }: { formula: string; currency?: string }) {
  return (
    <details className="min-w-0">
      <summary>
        {meterMessages.title}
        {currency && ' · ' + currency}
      </summary>
      <code className="mt-1 block rounded-control bg-field p-2 text-xs wrap-anywhere whitespace-pre-wrap text-soft">
        {formula.split(/(?=[+*/,-])/).map((part, index) => (
          <Fragment key={index}>
            {index > 0 && <wbr />}
            {part}
          </Fragment>
        ))}
      </code>
    </details>
  )
}

export function PriceRateSummary({ rule, title }: { rule: CreditPriceRule; title?: string }) {
  const sale = rule.sale?.rates
  const price = rule.program ? (
    <PriceFormula formula={rule.program.formula} />
  ) : sale ? (
    <MoneyRateSummary rates={sale} unit={rule.unit} />
  ) : rule.free ? (
    '免费'
  ) : (
    `${
      rule.tokens
        ? tokenRates
            .flatMap(([key, label]) => {
              const value = rule.tokens?.[key]
              return value === undefined ? [] : [`${label} ${formatCredits(value)}`]
            })
            .join(' · ')
        : formatCredits(rule.rate)
    } 积分 / ${denominators[rule.unit]}`
  )
  return (
    <div className="grid min-w-0 gap-1">
      {title && <span className="text-muted-foreground">{title}</span>}
      <div className="min-w-0 tabular-nums">{price}</div>
      {rule.items?.map(
        (item, index) =>
          item.saleRate && (
            <span key={index} className="tabular-nums">
              {item.name} · {chargeMeterLabels[item.meter]} ×{' '}
              {item.saleMoney
                ? item.saleMoney.rate + ' ' + item.saleMoney.currency
                : formatCredits(item.saleRate) +
                  ' 积分' +
                  (sale && (rule.autoExtras || rule.globalVersion) && !item.fixedCredits
                    ? '（跟随主价汇率）'
                    : '')}
            </span>
          ),
      )}
      {!sale && rule.referenceImageRate && (
        <span className="tabular-nums">
          参考图 +{formatCredits(rule.referenceImageRate)} 积分 / 张
        </span>
      )}
    </div>
  )
}

export function StoredCostSummary({ rule }: { rule: CreditPriceRule }) {
  if (!rule.cost && !rule.items?.some((item) => item.costRate)) return null
  return (
    <div className="grid gap-1">
      <span className="text-muted-foreground">供应商成本</span>
      {rule.cost && (
        <span className="tabular-nums">
          <MoneyRateSummary rates={rule.cost} unit={rule.costUnit ?? rule.unit} />
        </span>
      )}
      {rule.items?.map(
        (item, index) =>
          item.costRate && (
            <span key={index} className="tabular-nums">
              {item.name} · {chargeMeterLabels[item.meter]} × {item.costRate} {item.currency}
            </span>
          ),
      )}
    </div>
  )
}
