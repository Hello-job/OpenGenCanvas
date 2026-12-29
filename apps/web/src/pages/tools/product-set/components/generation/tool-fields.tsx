import { useId } from 'react'
import { Checkbox } from '@opengencanvas/ui/components/ui/beui/checkbox'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { ColorWheel } from '@/components/ui/color-wheel'
import { ProductOption } from '@opengencanvas/ui/components/product-set/option'
import { detailModules, retouchOptions } from '@opengencanvas/client/lib/product-set/tools'
import type { ProductSetSelection } from '@opengencanvas/client/types/image-tool'

export function ProductToolFields({
  selection: c,
  onChange,
  disabled,
}: {
  selection: ProductSetSelection
  onChange: (value: ProductSetSelection) => void
  disabled: boolean
}) {
  const colorId = useId()
  const regionId = useId()
  if (c.tool === 'detail-page')
    return (
      <section className="space-y-4" aria-label="详情页模块">
        <ProductOption
          label="版式"
          value={c.layout ?? 'aplus-web'}
          disabled={disabled}
          options={
            [
              ['aplus-web', '高级 A+（Web端）'],
              ['aplus-mobile', '高级 A+（移动端）'],
              ['aplus', '普通 A+'],
              ['detail', '详情页'],
            ] as [NonNullable<ProductSetSelection['layout']>, string][]
          }
          onChange={(layout) => onChange({ ...c, layout })}
        />
        <div className="grid grid-cols-2 gap-2">
          {detailModules.map(([key, label]) => (
            <Checkbox
              key={key}
              label={label}
              checked={c.modules?.includes(key) ?? false}
              disabled={
                disabled ||
                key === 'hero' ||
                (!c.modules?.includes(key) && (c.modules?.length ?? 0) >= 12)
              }
              className="min-h-8 text-sm [&_svg]:size-3.5"
              onCheckedChange={(checked) =>
                onChange({
                  ...c,
                  modules: checked
                    ? [...(c.modules ?? []), key]
                    : (c.modules ?? []).filter((value) => value !== key),
                })
              }
            />
          ))}
        </div>
      </section>
    )
  if (c.tool === 'hot-seller-replicate')
    return (
      <ProductOption
        label="复刻程度"
        value={c.replication ?? 'high'}
        disabled={disabled}
        options={
          [
            ['high', '高度复刻'],
            ['style', '参考风格'],
          ] as [NonNullable<ProductSetSelection['replication']>, string][]
        }
        onChange={(replication) => onChange({ ...c, replication })}
      />
    )
  if (c.tool === 'product-retouch')
    return (
      <section className="space-y-2" aria-label="优化项">
        <span className="block text-soft">优化项</span>
        <div className="flex flex-col gap-2">
          {retouchOptions.map(([key, label]) => (
            <Checkbox
              key={key}
              label={label}
              checked={c.optimizations?.includes(key) ?? false}
              disabled={
                disabled || (c.optimizations?.length === 1 && c.optimizations.includes(key))
              }
              className="min-h-8 text-sm [&_svg]:size-3.5"
              onCheckedChange={(checked) =>
                onChange({
                  ...c,
                  optimizations: checked
                    ? [...(c.optimizations ?? []), key]
                    : (c.optimizations ?? []).filter((value) => value !== key),
                })
              }
            />
          ))}
        </div>
      </section>
    )
  if (c.tool === 'product-recolor')
    return (
      <section className="space-y-3" aria-label="换色设置">
        <label htmlFor={colorId} className="block text-soft">
          目标颜色
        </label>
        <ColorWheel
          value={c.targetColor ?? '#FF0000'}
          disabled={disabled}
          onChange={(targetColor) => onChange({ ...c, targetColor })}
        />
        <div className="flex gap-2">
          <input
            type="color"
            aria-label="选择目标颜色"
            disabled={disabled}
            value={/^#[0-9a-fA-F]{6}$/.test(c.targetColor ?? '') ? c.targetColor : '#FF0000'}
            onChange={(event) => onChange({ ...c, targetColor: event.target.value })}
            className="size-10 shrink-0 cursor-pointer rounded-lg border border-border bg-transparent p-1"
          />
          <Input
            id={colorId}
            value={c.targetColor ?? ''}
            disabled={disabled}
            maxLength={7}
            aria-invalid={!/^#[0-9a-fA-F]{6}$/.test(c.targetColor ?? '')}
            onChange={(event) => onChange({ ...c, targetColor: event.target.value })}
            className="min-w-0 flex-1"
          />
        </div>
        <label htmlFor={regionId} className="block text-soft">
          换色部位
        </label>
        <Input
          id={regionId}
          value={c.region ?? ''}
          disabled={disabled}
          maxLength={120}
          onChange={(event) => onChange({ ...c, region: event.target.value })}
        />
      </section>
    )
  return null
}
