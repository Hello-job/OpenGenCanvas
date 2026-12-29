import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FluidSlider } from '@/components/video-editor/components/controls/range-slider-fluid'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useI18n } from '../../video-editor-context'

export function EditNumberField({
  label,
  placeholder,
  onClear,
  displayLabel,
  value,
  min,
  max,
  sliderMax = max,
  step = 0.1,
  unit,
  disabled,
  onPreview,
  onChange,
}: {
  label: string
  placeholder?: string
  onClear?: () => void
  displayLabel?: string
  value: number
  min: number
  max: number
  sliderMax?: number
  step?: number
  unit?: string
  disabled: boolean
  onPreview?: (value: number | undefined) => void
  onChange: (value: number) => void
}) {
  const { t } = useI18n()
  const name = t(`videoEditor.${label}`)
  const [draft, setDraft] = useState<{ base: number; text: string } | null>(null)
  const activeDraft = draft?.base === value ? draft : null
  const precision = Math.min(6, Math.max(2, String(step).split('.')[1]?.length ?? 0))
  const text = activeDraft?.text ?? (placeholder ? '' : String(Number(value.toFixed(precision))))
  const parsed = Number(text)
  const current = text.trim() && Number.isFinite(parsed) ? parsed : value
  const preview = (text: string) => {
    setDraft({ base: value, text })
    const n = Number(text)
    onPreview?.(text.trim() && Number.isFinite(n) ? Math.max(min, Math.min(max, n)) : undefined)
  }
  const cancel = () => {
    setDraft(null)
    onPreview?.(undefined)
  }
  const commit = (next: number) => {
    cancel()
    if (disabled || !Number.isFinite(next)) return
    const clean = Math.max(min, Math.min(max, next))
    if (placeholder || clean !== value) onChange(clean)
  }
  const commitInput = () => {
    if (!activeDraft) return
    if (text.trim()) commit(parsed)
    else {
      cancel()
      onClear?.()
    }
  }
  return (
    <FluidSlider
      className={cn('h-8 bg-field hover:bg-surface-hover', displayLabel && 'edit-compact-number')}
      label={displayLabel ?? name}
      aria-label={name}
      min={min}
      max={Math.min(max, Math.max(sliderMax, value))}
      step={step}
      value={current}
      disabled={disabled}
      format={(next) => `${Number(next.toFixed(precision))}${unit ?? ''}`}
      onValueChange={(next) => preview(String(next))}
      onValueCommit={commit}
      onValueCancel={cancel}
      renderValue={() => (
        <span className="flex items-center gap-1 text-xs font-normal">
          <Input
            aria-label={name}
            className="h-8 min-w-0 [appearance:textfield] rounded-control border-0 bg-transparent px-1 text-right text-xs font-normal tabular-nums [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
            placeholder={placeholder}
            style={{
              width: placeholder && !text ? '7rem' : `${Math.max(3, text.length + 1)}ch`,
            }}
            type="number"
            value={text}
            min={min}
            max={max}
            step={step}
            disabled={disabled}
            onChange={(e) => preview(e.target.value)}
            onBlur={commitInput}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                cancel()
              }
            }}
          />
          {unit && (!placeholder || text) && <span className="text-inherit">{unit}</span>}
        </span>
      )}
    />
  )
}
