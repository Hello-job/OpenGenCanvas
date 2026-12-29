import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import {
  parameterLabel,
  type ParameterField,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import { cn } from '@opengencanvas/ui/lib/utils'

export function ToolParameter({
  field,
  value,
  disabled,
  onChange,
  contentClassName,
}: {
  field: ParameterField
  value?: ParameterValue
  disabled: boolean
  onChange: (value: ParameterValue) => void
  contentClassName?: string
}) {
  if (field.kind === 'range')
    return (
      <label className="flex min-h-9 items-center gap-2 rounded-lg bg-surface px-3 text-soft">
        {field.label}
        <input
          type="number"
          aria-label={field.label}
          disabled={disabled}
          min={field.min}
          max={field.max}
          step={field.step}
          value={typeof value === 'number' ? value : ''}
          onChange={(event) => onChange(event.target.valueAsNumber)}
          className="w-20 bg-transparent outline-none"
        />
      </label>
    )
  const selected = field.options.findIndex((option) => option.value === value)
  return (
    <Tooltip content={field.label}>
      <div>
        <Select
          value={selected >= 0 ? String(selected) : ''}
          disabled={disabled}
          onValueChange={(index) => {
            const option = field.options[Number(index)]
            if (option) onChange(option.value)
          }}
        >
          <SelectTrigger
            aria-label={field.label}
            className="h-9 w-auto min-w-20 border-transparent bg-surface"
          >
            {field.visual === 'ratio' && <RatioSymbol value={String(value ?? '')} />}
            {parameterLabel(field, value)}
          </SelectTrigger>
          <SelectContent className={cn(contentClassName)}>
            {field.options.map((option, index) => (
              <SelectItem
                key={String(option.value)}
                value={String(index)}
                label={parameterLabel(field, option.value)}
              >
                {field.visual === 'ratio' ? (
                  <span className="flex items-center gap-2">
                    <RatioSymbol value={String(option.value)} />
                    <span>{parameterLabel(field, option.value)}</span>
                  </span>
                ) : (
                  parameterLabel(field, option.value)
                )}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
    </Tooltip>
  )
}
