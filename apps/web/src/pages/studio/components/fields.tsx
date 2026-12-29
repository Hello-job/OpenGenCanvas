import { Input } from '@opengencanvas/ui/components/ui/input'
import type { StudioVector } from '@/types/studio'

export function StudioNumber({
  label,
  value,
  onChange,
  min,
  max,
  step = 0.1,
}: {
  label: string
  value: number
  onChange: (value: number) => void
  min?: number
  max?: number
  step?: number
}) {
  return (
    <label className="flex min-w-0 items-center justify-between gap-3 text-contrast/55 light:text-muted-foreground">
      <span>{label}</span>
      <Input
        aria-label={label}
        className="h-8 w-24 rounded-md border-contrast/5 bg-contrast/5 px-2 py-1 text-right text-sm text-contrast/85 tabular-nums focus-visible:outline-none"
        type="number"
        value={Number(value.toFixed(3))}
        step={step}
        min={min}
        max={max}
        onChange={(event) => {
          const n = event.currentTarget.valueAsNumber
          if (
            Number.isFinite(n) &&
            (min === undefined || n >= min) &&
            (max === undefined || n <= max)
          )
            onChange(n)
        }}
      />
    </label>
  )
}
export function StudioVectorField({
  label,
  value,
  onChange,
  scale = false,
  degrees = false,
}: {
  label: string
  value: StudioVector
  onChange: (value: StudioVector) => void
  scale?: boolean
  degrees?: boolean
}) {
  return (
    <fieldset className="space-y-2">
      <legend className="mb-2 text-contrast/55 light:text-muted-foreground">{label}</legend>
      <div className="grid grid-cols-3 gap-1.5">
        {['X', 'Y', 'Z'].map((axis, index) => (
          <label
            key={axis}
            className="flex min-w-0 items-center gap-1 rounded-md bg-contrast/5 px-2"
          >
            <span className="text-contrast/55 light:text-muted-foreground">{axis}</span>
            <Input
              type="number"
              aria-label={`${label} ${axis}`}
              value={Number((degrees ? (value[index] * 180) / Math.PI : value[index]).toFixed(2))}
              min={scale ? 0.001 : -10000}
              max={scale ? 1000 : 10000}
              step={degrees ? 1 : 0.1}
              className="h-8 w-full rounded-none border-0 bg-transparent px-0 py-0 text-right text-sm tabular-nums focus-visible:outline-none"
              onChange={(event) => {
                const n = event.currentTarget.valueAsNumber
                if (!Number.isFinite(n) || (scale && n < 0.001)) return
                const next = [...value] as StudioVector
                next[index] = degrees ? (n * Math.PI) / 180 : n
                onChange(next)
              }}
            />
          </label>
        ))}
      </div>
    </fieldset>
  )
}
