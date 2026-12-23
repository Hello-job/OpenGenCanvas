import { Checkbox } from '@openmera/ui/components/ui/beui/checkbox'
import { AdminField, AdminNumber } from '@/pages/admin/components/form-fields'
import { FormSelect as Select } from '@/components/ui/form-select'
import { FormError } from '@openmera/ui/components/ui/form-error'
import type { ParameterField, ParameterValue } from '@openmera/client/lib/models/parameters'
import type { Override } from '../types'
import { modelParameterMessages as messages } from '@/i18n/messages/model-parameters'

function sameValue(left: ParameterValue, right: ParameterValue) {
  return JSON.stringify(left) === JSON.stringify(right)
}

export function ParameterSetting({
  field,
  override,
  change,
}: {
  field: ParameterField
  override?: Override
  change: (value: Override) => void
}) {
  const value = override?.default ?? field.default
  const options = field.kind === 'choices' ? field.options : []
  const allowed = override?.allowed ?? options.map((o) => o.value)
  const invalid =
    field.kind === 'choices' && (!allowed.length || !allowed.some((v) => sameValue(v, value)))
  return (
    <section className="border-t border-admin-line pt-5 pb-1 [&_h3]:mt-0 [&_h3]:mb-4 [&_h3]:text-sm [&_h3]:font-medium [&>label]:grid-cols-[70px_1fr] [&>label]:items-center">
      <h3>{field.label}</h3>
      {field.kind === 'choices' ? (
        <>
          <div
            className="mb-4 flex flex-wrap gap-2 [&_label]:m-0 [&_label]:flex [&_label]:items-center [&_label]:gap-2 [&_label]:rounded-[var(--radius-control)] [&_label]:border [&_label]:border-line [&_label]:bg-surface [&_label]:px-2 [&_label]:py-2 [&_label]:text-sm"
            role="group"
            aria-label={messages.allowedChoices(field.label)}
          >
            {field.options.map((option) => (
              <Checkbox
                key={String(option.value)}
                className="mb-6 min-h-8 [&_button]:size-3.5 [&_svg]:size-3.5"
                label={option.label}
                aria-label={messages.allowChoice(field.label, option.label)}
                checked={allowed.some((v) => sameValue(v, option.value))}
                onCheckedChange={(checked) =>
                  change({
                    ...override,
                    allowed: checked
                      ? field.options
                          .map((o) => o.value)
                          .filter(
                            (v) =>
                              sameValue(v, option.value) || allowed.some((a) => sameValue(a, v)),
                          )
                      : allowed.filter((v) => !sameValue(v, option.value)),
                  })
                }
              />
            ))}
          </div>
          <AdminField>
            {messages.defaultValue}
            <Select
              aria-label={messages.fieldDefault(field.label)}
              value={JSON.stringify(value)}
              onValueChange={(nextValue) =>
                change({ ...override, default: JSON.parse(nextValue) as ParameterValue })
              }
            >
              {field.options.map((option) => (
                <option
                  key={String(option.value)}
                  value={JSON.stringify(option.value)}
                  disabled={!allowed.some((v) => sameValue(v, option.value))}
                >
                  {option.label}
                </option>
              ))}
            </Select>
          </AdminField>
          {invalid && <FormError>{messages.invalidChoices}</FormError>}
        </>
      ) : (
        <div className="grid grid-cols-3 gap-3.5">
          <AdminField>
            {messages.minimum}
            <AdminNumber
              label={messages.fieldMinimum(field.label)}
              min={field.min}
              max={field.max}
              step={field.step}
              value={override?.min ?? field.min}
              onChange={(value) => change({ ...override, min: value })}
            />
          </AdminField>
          <AdminField>
            {messages.maximum}
            <AdminNumber
              label={messages.fieldMaximum(field.label)}
              min={field.min}
              max={field.max}
              step={field.step}
              value={override?.max ?? field.max}
              onChange={(value) => change({ ...override, max: value })}
            />
          </AdminField>
          <AdminField>
            {messages.defaultValue}
            <AdminNumber
              label={messages.fieldDefault(field.label)}
              min={override?.min ?? field.min}
              max={override?.max ?? field.max}
              step={field.step}
              value={typeof value === 'number' ? value : field.min}
              onChange={(value) => change({ ...override, default: value })}
            />
          </AdminField>
        </div>
      )}
    </section>
  )
}
