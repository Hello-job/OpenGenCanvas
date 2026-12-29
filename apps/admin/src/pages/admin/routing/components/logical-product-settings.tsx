import type { ParameterField } from '@opengencanvas/client/lib/models/parameters'
import { modelIconKeys } from '@opengencanvas/client/lib/models/icons'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@/components/ui/beui/input'
import { FormSelect } from '@/components/ui/form-select'
import { ParameterSetting } from '@/pages/admin/model-management/components/parameter-setting'
import { AdminField, AdminFieldGroup, AdminNumber } from '@/pages/admin/components/form-fields'
import type { LogicalModelInput } from '../types'

function availableFields(
  routes: LogicalModelInput['routes'],
  channels: Map<string, CreditPriceModel>,
) {
  const fields = new Map<string, ParameterField>()
  for (const route of routes
    .filter((r) => r.enabled)
    .sort((a, b) => b.priority - a.priority || a.channelModelId.localeCompare(b.channelModelId))) {
    for (const field of channels.get(route.channelModelId)?.model.fields ?? []) {
      const base = fields.get(field.key)
      if (!base) fields.set(field.key, field)
      else if (base.kind === 'choices' && field.kind === 'choices') {
        fields.set(field.key, {
          ...base,
          options: [
            ...base.options,
            ...field.options.filter((o) => !base.options.some((b) => o.value === b.value)),
          ],
        })
      } else if (base.kind === 'range' && field.kind === 'range') {
        fields.set(field.key, {
          ...base,
          min: Math.min(base.min, field.min),
          max: Math.max(base.max, field.max),
        })
      }
    }
  }
  return [...fields.values()]
}

export function LogicalProductSettings({
  draft,
  change,
  channels,
}: {
  draft: LogicalModelInput
  change: (value: LogicalModelInput) => void
  channels: Map<string, CreditPriceModel>
}) {
  const display = draft.presentation ?? {}
  const update = (patch: LogicalModelInput['presentation']) =>
    change({ ...draft, presentation: { ...display, ...patch } })
  const fields = availableFields(draft.routes, channels)
  const customized = Object.keys(draft.overrides ?? {}).length
  return (
    <>
      <AdminFieldGroup title="展示设置" className="border-t border-line pt-3">
        <div className="admin-field-pair">
          <AdminField>
            模型系列
            <FormSelect
              aria-label="模型系列"
              value={display.icon || 'auto'}
              onValueChange={(icon) => update({ icon: icon === 'auto' ? '' : icon })}
            >
              <option value="auto">自动识别</option>
              {modelIconKeys.map((key) => (
                <option value={key} key={key}>
                  {key}
                </option>
              ))}
            </FormSelect>
          </AdminField>
          <AdminField>
            排序
            <AdminNumber
              label="排序"
              value={display.sortOrder ?? 0}
              min={0}
              max={1000000}
              onChange={(sortOrder) => update({ sortOrder })}
            />
          </AdminField>
        </div>
        <AdminField>
          模型描述
          <Input
            maxLength={200}
            value={display.description ?? ''}
            onChange={(e) => update({ description: e.target.value })}
          />
        </AdminField>
      </AdminFieldGroup>
      {(fields.length > 0 || customized > 0) && (
        <AdminFieldGroup title={customized ? `公开参数（${customized}）` : '公开参数'}>
          {customized > 0 && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => change({ ...draft, overrides: {} })}
            >
              恢复全部渠道默认值
            </Button>
          )}
          {fields.map((field) => (
            <ParameterSetting
              key={field.key}
              field={field}
              override={draft.overrides?.[field.key]}
              change={(value) =>
                change({ ...draft, overrides: { ...draft.overrides, [field.key]: value } })
              }
            />
          ))}
        </AdminFieldGroup>
      )}
    </>
  )
}
