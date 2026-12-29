import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'

export function DirectorTimeInput({
  label,
  value,
  min,
  max,
  disabled,
  integral = false,
  onCommit,
}: {
  label: string
  value: number
  min: number
  max: number
  integral?: boolean
  disabled?: boolean
  onCommit: (seconds: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  return (
    <Input
      type="number"
      aria-label={label}
      title={label}
      min={min}
      max={max}
      step={integral ? 1 : 0.01}
      disabled={disabled}
      value={draft ?? value.toFixed(integral ? 0 : 2)}
      className="h-8 w-16 shrink-0 rounded-lg border-transparent bg-field px-1 text-center text-sm tabular-nums focus-visible:border-border-strong focus-visible:ring-0"
      onFocus={(event) => event.currentTarget.select()}
      onChange={(event) => setDraft(event.currentTarget.value)}
      onBlur={() => {
        if (draft !== null && draft.trim() && Number.isFinite(Number(draft))) {
          onCommit(
            Math.min(max, Math.max(min, integral ? Math.round(Number(draft)) : Number(draft))),
          )
        }
        setDraft(null)
      }}
      onKeyDown={(event) => {
        if (event.key === 'Enter') event.currentTarget.blur()
      }}
    />
  )
}
