import { MeterItems } from '@/pages/admin/metering/components/meter-items'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import type { CreditPriceModel, CreditPriceRule } from '@opengencanvas/client/types/credits'
type Item = NonNullable<CreditPriceRule['items']>[number]

export function PriceChargeItems({
  target,
  action,
  items,
  change,
  automatic,
  allowMainRate,
  baseCny,
  baseUsd,
  free,
}: {
  target: Pick<CreditPriceModel, 'model' | 'tokenMetering'>
  action: string
  items: Item[]
  change: (items: Item[]) => void
  automatic?: boolean
  allowMainRate?: boolean
  baseCny?: string
  baseUsd?: string
  free: boolean
}) {
  return (
    <MeterItems<Item>
      target={target}
      action={action}
      items={items}
      change={change}
      newItem={() => ({ name: '', meter: 'request', fixedCredits: automatic ? undefined : true })}
      renderRate={(item, update) =>
        !automatic && (
          <ItemSale
            item={item}
            disabled={free}
            allowMainRate={allowMainRate}
            baseCny={baseCny}
            baseUsd={baseUsd}
            update={update}
          />
        )
      }
    />
  )
}

function ItemSale({
  item,
  disabled,
  allowMainRate,
  baseCny,
  baseUsd,
  update,
}: {
  item: Item
  disabled: boolean
  allowMainRate?: boolean
  baseCny?: string
  baseUsd?: string
  update: (patch: Partial<Item>) => void
}) {
  const money = item.saleMoney
  const unit = money?.currency ?? (allowMainRate && !item.fixedCredits ? 'main' : 'credits')
  return (
    <>
      <label className="grid gap-2">
        售价单位
        <FormSelect
          value={unit}
          disabled={disabled}
          onValueChange={(value) => {
            if (value === 'USD' || value === 'CNY') {
              update({
                fixedCredits: undefined,
                saleRate: undefined,
                saleMoney: {
                  currency: value,
                  rate: '',
                  cnyPerCredit: money?.cnyPerCredit || baseCny || '',
                  cnyPerUsd: value === 'USD' ? baseUsd : undefined,
                },
              })
            } else
              update({
                saleMoney: undefined,
                fixedCredits: value === 'credits',
                saleRate: money ? undefined : item.saleRate,
              })
          }}
        >
          <option value="credits">积分</option>
          <option value="CNY">人民币（CNY）</option>
          <option value="USD">美元（USD）</option>
          {allowMainRate && <option value="main">积分（跟随主价汇率）</option>}
        </FormSelect>
      </label>
      <label className="grid gap-2">
        用户单价
        <Input
          inputMode="decimal"
          disabled={disabled}
          required={!!money}
          value={money?.rate ?? item.saleRate ?? ''}
          onChange={(e) =>
            update(
              money
                ? { saleMoney: { ...money, rate: e.target.value } }
                : { saleRate: e.target.value },
            )
          }
        />
      </label>
      {money && (
        <label className="grid gap-2">
          每积分人民币（¥）
          <Input
            inputMode="decimal"
            disabled={disabled}
            required
            value={money.cnyPerCredit}
            onChange={(e) => update({ saleMoney: { ...money, cnyPerCredit: e.target.value } })}
          />
        </label>
      )}
      {money?.currency === 'USD' && (
        <label className="grid gap-2">
          每美元人民币（¥）
          <Input
            inputMode="decimal"
            disabled={disabled}
            required
            value={money.cnyPerUsd ?? ''}
            onChange={(e) => update({ saleMoney: { ...money, cnyPerUsd: e.target.value } })}
          />
        </label>
      )}
    </>
  )
}
