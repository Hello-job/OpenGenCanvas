import { ParameterPicker } from '@/pages/admin/metering/components/parameter-picker'
import type { Parameters } from '@opengencanvas/client/lib/models/parameters'
import { executionActions } from '@opengencanvas/client/lib/credits/execution'
import type { GatewayItem } from '@/pages/admin/metering/types'
import { FormSelect } from '@/components/ui/form-select'
import { AdminFieldGroup } from '@/pages/admin/components/form-fields'

type Target = Pick<GatewayItem, 'model' | 'actions'>
type Scope = { action: string; when: Parameters }

export function priceScopeName({ action, when }: Scope, model: Target['model']) {
  const conditions = Object.entries(when).map(([key, value]) => {
    const field = model.fields.find((candidate) => candidate.key === key)
    return field?.kind === 'choices'
      ? (field.options.find((option) => option.value === value)?.label ?? value)
      : value
  })
  return [executionActions[action] ?? action, ...conditions].join(' · ')
}

export function PriceRuleScope({
  target,
  scope,
  changeAction,
  changeWhen,
}: {
  target: Target
  scope: Scope
  changeAction: (value: string) => void
  changeWhen: (value: Parameters) => void
}) {
  const { action, when } = scope
  const hasActions = target.actions.length > 1
  const hasFields =
    (action === 'generation' || action === 'video_reference') && target.model.fields.length > 0
  const scoped = action !== target.actions[0] || Object.keys(when).length > 0
  if (!hasActions && !hasFields && !scoped) return null

  const label = scoped
    ? priceScopeName(scope, target.model)
    : hasActions
      ? '动作与规格'
      : '规格条件'
  return (
    <AdminFieldGroup title={label}>
      <div className="grid gap-3">
        {hasActions && (
          <label className="grid gap-2">
            动作
            <FormSelect aria-label="动作" value={action} onValueChange={changeAction}>
              {target.actions.map((value) => (
                <option key={value} value={value}>
                  {executionActions[value] ?? value}
                </option>
              ))}
            </FormSelect>
          </label>
        )}
        {hasFields && (
          <ParameterPicker model={target.model} optional values={when} change={changeWhen} />
        )}
      </div>
    </AdminFieldGroup>
  )
}
