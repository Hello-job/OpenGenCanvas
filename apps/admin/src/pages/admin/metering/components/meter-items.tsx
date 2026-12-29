import type { ReactNode } from 'react'
import type { GatewayItem, PurchaseItem } from '../types'
import { Plus, Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormSelect } from '@/components/ui/form-select'
import { Input } from '@/components/ui/beui/input'
import { chargeMeterLabels, priceUnits } from '../utils/price-units'
type MeterFields = Pick<PurchaseItem, 'name' | 'meter' | 'minOutputSeconds' | 'included'>
export function MeterItems<T extends MeterFields>({
  target,
  action,
  items,
  change,
  newItem,
  renderRate,
}: {
  target: Pick<GatewayItem, 'model' | 'tokenMetering'>
  action: string
  items: T[]
  change: (items: T[]) => void
  newItem: () => T
  renderRate: (item: T, update: (patch: Partial<T>) => void) => ReactNode
}) {
  const meters: MeterFields['meter'][] = priceUnits(target, action).filter((u) => u !== 'token')
  const model = target.model
  if ((model.maxImages ?? 0) > 0 && ['generation', 'video_reference'].includes(action))
    meters.push('reference_images')
  if (model.kind === 'video' && (model.maxVideos ?? 0) > 0) {
    meters.push('reference_seconds')
    if (action === 'video_reference' && meters.includes('second'))
      meters.push('reference_floor_seconds')
  }
  if (meters.includes('kilochars')) meters.push('characters')
  function update(index: number, patch: Partial<MeterFields>) {
    change(items.map((item, i) => (i === index ? { ...item, ...patch } : item)))
  }
  return (
    <div className="grid gap-3 sm:col-span-2">
      {items.map((item, index) => (
        <fieldset key={index} className="grid gap-3 border-t border-line pt-3 sm:grid-cols-2">
          <legend className="sr-only">收费项 {index + 1}</legend>
          <label className="grid gap-2">
            收费项名称
            <Input
              required
              maxLength={80}
              value={item.name}
              onChange={(e) => update(index, { name: e.target.value })}
            />
          </label>
          <label className="grid gap-2">
            计量依据
            <FormSelect
              value={item.meter}
              onValueChange={(v) =>
                update(index, { meter: v as MeterFields['meter'], included: undefined })
              }
            >
              {!meters.includes(item.meter) && (
                <option disabled value={item.meter}>
                  {chargeMeterLabels[item.meter]}（当前动作不支持）
                </option>
              )}
              {meters.map((m) => (
                <option key={m} value={m}>
                  {chargeMeterLabels[m]}
                </option>
              ))}
            </FormSelect>
          </label>
          {renderRate(item, (patch) => update(index, patch))}
          {item.meter === 'reference_images' && (
            <label className="grid gap-2">
              免费参考图（张）
              <Input
                type="number"
                min={0}
                max={10000}
                step={1}
                value={item.included ?? ''}
                onChange={(e) => update(index, { included: Number(e.target.value) || undefined })}
              />
            </label>
          )}
          {model.kind === 'video' && model.fields.some((f) => f.key === 'duration') && (
            <label className="grid gap-2">
              起计输出时长（秒）
              <Input
                type="number"
                min={0}
                max={10000}
                step={1}
                value={item.minOutputSeconds ?? ''}
                onChange={(e) =>
                  update(index, { minOutputSeconds: Number(e.target.value) || undefined })
                }
              />
            </label>
          )}
          <div className="flex justify-end sm:col-span-2">
            <IconButton
              type="button"
              aria-label={`移除收费项 ${index + 1}`}
              onClick={() => change(items.filter((_, i) => i !== index))}
            >
              <Trash2 />
            </IconButton>
          </div>
        </fieldset>
      ))}
      <Button
        type="button"
        size="sm"
        variant="ghost"
        className="justify-self-start"
        disabled={items.length >= 32}
        onClick={() => change([...items, newItem()])}
      >
        <Plus className="size-3.5" />
        添加收费项
      </Button>
    </div>
  )
}
