import type { Tier } from '../types'
import { meterMessages } from '@/i18n/messages/metering'
import type { components } from '@opengencanvas/contracts'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { useId } from 'react'
type SupplierRates = components['schemas']['CreditSupplierRates']
export function billedTokenRates(rates: SupplierRates): SupplierRates {
  return { currency: rates.currency, input: '0', output: rates.output }
}
const symbols: Record<SupplierRates['currency'], string> = { CNY: '¥', USD: '$' }
export const denominators: Record<Tier['unit'], string> = {
  expression: meterMessages.title,
  request: '次',
  second: '秒',
  kilochars: '千字',
  token: '百万 Token',
}
export const tokenRates = [
  ['input', '输入'],
  ['output', '输出'],
  ['cachedInput', '缓存命中'],
] as const

function rateUnit(rates: SupplierRates, unit: Tier['unit']) {
  const symbol = symbols[rates.currency]
  return unit === 'token' && rates.tokenBasis === 'tokens_per_currency'
    ? `Token / ${symbol}`
    : `${symbol} / ${denominators[unit]}`
}

export function MoneyRateFields({
  rates,
  unit,
  sale,
  billedTokens,
  referenceImages,
  onChange,
}: {
  rates: SupplierRates
  unit: Tier['unit']
  sale?: boolean
  billedTokens?: boolean
  referenceImages?: boolean
  onChange: (rates: SupplierRates) => void
}) {
  const fieldId = useId()
  const priceUnit = rateUnit(billedTokens ? billedTokenRates(rates) : rates, unit)
  const name = sale ? '售价' : '成本'
  const fields = billedTokens
    ? ([['output', `计费 Token ${name}（${priceUnit}）`]] as const)
    : unit === 'token'
      ? tokenRates.map(([key, label]) => [key, `${label}${name}（${priceUnit}）`] as const)
      : ([['rate', `${name}（${priceUnit}）`]] as const)
  const basis = rates.tokenBasis ?? 'per_million'
  const symbol = symbols[rates.currency]
  const rateFields = referenceImages
    ? [...fields, ['referenceImage', `参考图附加${name}（${symbol} / 张）`] as const]
    : fields
  const basisLabel = `${name}报价单位`
  return (
    <div className="grid gap-3">
      {(!sale || (unit === 'token' && !billedTokens)) && (
        <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
          {!sale && (
            <label className="grid gap-2">
              成本币种
              <FormSelect
                aria-label="成本币种"
                value={rates.currency}
                onValueChange={(value) =>
                  onChange({
                    currency: value as SupplierRates['currency'],
                    tokenBasis: rates.tokenBasis,
                  })
                }
              >
                <option value="USD">美元（USD）</option>
                <option value="CNY">人民币（CNY）</option>
              </FormSelect>
            </label>
          )}
          {unit === 'token' && !billedTokens && (
            <label className="grid gap-2">
              {basisLabel}
              <FormSelect
                aria-label={basisLabel}
                value={basis}
                onValueChange={(value) =>
                  onChange({
                    currency: rates.currency,
                    tokenBasis: value as SupplierRates['tokenBasis'],
                  })
                }
              >
                <option value="per_million">{symbol} / 百万 Token</option>
                <option value="tokens_per_currency">Token / {symbol}</option>
              </FormSelect>
            </label>
          )}
        </div>
      )}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(9rem,1fr))] gap-3">
        {rateFields.map(([key, label]) => (
          <label key={key} htmlFor={`${fieldId}-${key}`} className="grid gap-2">
            {label}
            <Input
              id={`${fieldId}-${key}`}
              name={key}
              inputMode="decimal"
              value={rates[key] ?? ''}
              maxLength={26}
              required={key !== 'cachedInput' && key !== 'referenceImage'}
              onChange={(event) => onChange({ ...rates, [key]: event.target.value || undefined })}
            />
          </label>
        ))}
      </div>
    </div>
  )
}

export function MoneyRateSummary({ rates, unit }: { rates: SupplierRates; unit: Tier['unit'] }) {
  const values =
    unit === 'token'
      ? tokenRates.flatMap(([key, label]) =>
          rates[key] === undefined ? [] : [`${label} ${rates[key]}`],
        )
      : [rates.rate]
  const base = `${values.join(' · ')} ${rateUnit(rates, unit)}`
  return rates.referenceImage
    ? `${base} · 参考图 +${rates.referenceImage} ${symbols[rates.currency]} / 张`
    : base
}
