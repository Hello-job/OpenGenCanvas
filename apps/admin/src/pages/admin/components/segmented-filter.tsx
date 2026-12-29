import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

export function SegmentedFilter<T extends string>({
  label,
  options,
  value,
  onChange,
}: {
  label: string
  options: readonly { value: T; label: string; count?: number }[]
  value: T
  onChange: (value: T) => void
}) {
  return (
    <div role="group" aria-label={label} className="admin-segments">
      {options.map((option) => (
        <Button
          key={option.value}
          size="sm"
          variant="ghost"
          aria-pressed={value === option.value}
          onClick={() => onChange(option.value)}
        >
          {option.label}
          {option.count !== undefined && (
            <span className="text-[11px] text-muted-foreground">{option.count}</span>
          )}
        </Button>
      ))}
    </div>
  )
}
