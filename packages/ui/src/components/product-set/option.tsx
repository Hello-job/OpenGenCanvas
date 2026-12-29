import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'

export function ProductOption<T extends string>({
  label,
  value,
  options,
  disabled,
  onChange,
}: {
  label: string
  value: T
  options: [T, string][]
  disabled: boolean
  onChange: (value: T) => void
}) {
  return (
    <div className="space-y-2">
      <span className="block text-soft">{label}</span>
      <Select
        value={value}
        disabled={disabled}
        onValueChange={(next) => {
          const found = options.find(([key]) => key === next)
          if (found) onChange(found[0])
        }}
      >
        <SelectTrigger aria-label={label} className="h-10 border-border bg-surface-dim">
          {options.find(([key]) => key === value)?.[1]}
        </SelectTrigger>
        <SelectContent>
          {options.map(([key, name]) => (
            <SelectItem key={key} value={key} label={name}>
              {name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}
