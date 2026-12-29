import type { GatewayItem } from '@/pages/admin/metering/types'
import { Input } from '@/components/ui/beui/input'
import type { Parameters } from '@opengencanvas/client/lib/models/parameters'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'
export function ParameterPicker({
  model,
  values,
  change,
  optional = false,
}: {
  model: GatewayItem['model']
  values: Parameters
  change: (next: Parameters) => void
  optional?: boolean
}) {
  return (
    <div className="grid gap-4">
      {model.fields.map((field) => (
        <label key={field.key} className="grid gap-2">
          {field.label}
          {field.kind === 'choices' ? (
            <Select
              value={values[field.key] === undefined ? '*' : JSON.stringify(values[field.key])}
              onValueChange={(value) => {
                const next = { ...values }
                if (value === '*') delete next[field.key]
                else next[field.key] = JSON.parse(value) as Parameters[string]
                change(next)
              }}
            >
              <SelectTrigger aria-label={field.label}>
                <SelectValue placeholder="任意" />
              </SelectTrigger>
              <SelectContent>
                {optional && <SelectItem value="*">任意</SelectItem>}
                {field.options.map((option) => (
                  <SelectItem
                    key={JSON.stringify(option.value)}
                    value={JSON.stringify(option.value)}
                  >
                    {option.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : (
            <Input
              name={field.key}
              type="number"
              value={values[field.key] === undefined ? '' : String(values[field.key])}
              placeholder={optional ? '任意' : undefined}
              min={field.min}
              max={field.max}
              step={field.step}
              required={!optional}
              onChange={(e) => {
                const next = { ...values }
                if (e.target.value === '') delete next[field.key]
                else if (Number.isFinite(e.target.valueAsNumber))
                  next[field.key] = e.target.valueAsNumber
                change(next)
              }}
            />
          )}
        </label>
      ))}
    </div>
  )
}
