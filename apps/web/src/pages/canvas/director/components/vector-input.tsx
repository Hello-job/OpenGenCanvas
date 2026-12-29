import { Input } from '@opengencanvas/ui/components/ui/input'
import type { DirectorVector3 } from '@/types/director'

type VectorInputProps = {
  value: DirectorVector3
  onChange: (value: DirectorVector3) => void
  step?: number
}

const AXES = ['X', 'Y', 'Z'] as const

export function VectorInput({ value, onChange, step = 0.1 }: VectorInputProps) {
  return (
    <div className="grid grid-cols-3 gap-1">
      {AXES.map((axis, index) => (
        <label
          key={axis}
          className="flex h-8 items-center rounded-[var(--radius-control)] bg-contrast/8 px-2"
        >
          <span className="mr-1.5 text-sm text-contrast/42 light:text-muted-foreground">
            {axis}
          </span>
          <Input
            type="number"
            step={step}
            value={Number(value[index].toFixed(3))}
            className="h-8 border-0 bg-transparent p-0 text-sm shadow-none focus-visible:ring-0"
            onChange={(event) => {
              const next = [...value] as DirectorVector3
              next[index] = Number(event.currentTarget.value) || 0
              onChange(next)
            }}
          />
        </label>
      ))}
    </div>
  )
}
