import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useSlider } from '@/components/video-editor/hooks/use-slider'
import { cn } from '@opengencanvas/ui/lib/utils'

export function MediaSettingField({
  label,
  prefix,
  value,
  min,
  max,
  suffix = '',
  signed = false,
  logarithmic = false,
  disabled,
  mixed,
  onChange,
}: {
  label: string
  prefix?: string
  value: number
  min?: number
  max?: number
  suffix?: string
  signed?: boolean
  logarithmic?: boolean
  disabled: boolean
  mixed?: string
  onChange: (value: number) => void
}) {
  const [draft, setDraft] = useState<string>()
  const [moving, setMoving] = useState<number>()
  const bounded = min !== undefined && max !== undefined
  const format = (n: number) =>
    `${signed && n > 0 ? '+' : ''}${logarithmic ? n.toFixed(2) : Number(n.toFixed(2))}${suffix}`
  const commit = (n: number) => {
    setDraft(undefined)
    setMoving(undefined)
    if (
      disabled ||
      !Number.isFinite(n) ||
      n < (min ?? -Infinity) ||
      n > (max ?? Infinity) ||
      (!mixed && Math.abs(n - value) < 1e-7)
    )
      return
    onChange(n)
  }
  const { trackProps, sliderProps, percent } = useSlider({
    value: moving ?? value,
    min,
    max,
    step: 0.01,
    relativeDrag: true,
    logarithmic,
    disabled,
    'aria-label': label,
    formatValueText: format,
    onValueChange: setMoving,
    onValueCommit: commit,
    onValueCancel: () => setMoving(undefined),
  })
  return (
    <div
      className={cn(
        'flex h-8 min-w-0 flex-1 items-center gap-2',
        !bounded && 'rounded-lg bg-surface-raised pl-2 focus-within:bg-field hover:bg-field',
      )}
    >
      {bounded ? (
        <div
          {...trackProps}
          className={cn(
            'relative h-8 min-w-0 flex-1 touch-none overflow-hidden rounded-lg bg-surface-raised select-none',
            disabled ? 'opacity-50' : 'cursor-ew-resize hover:bg-field',
          )}
        >
          <span
            className="absolute inset-y-0 left-0 rounded-lg bg-foreground/5"
            style={{ width: percent + '%' }}
          />
          <span
            className="absolute inset-y-[7px] w-1 rounded-full bg-foreground/15"
            style={{
              left: `clamp(4px,calc(${percent}% - 8px),calc(100% - 8px))`,
            }}
          />
          <span
            {...sliderProps}
            className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
          />
        </div>
      ) : (
        <span className="text-muted-foreground">{prefix}</span>
      )}
      <Input
        data-slider-value=""
        aria-label={label}
        inputMode="decimal"
        disabled={disabled}
        className={cn(
          'h-8 min-w-0 rounded-lg border-0 px-2 text-[0.8125rem] font-normal tabular-nums',
          bounded
            ? 'w-16 shrink-0 bg-surface-raised text-center hover:bg-field'
            : 'bg-transparent text-right',
        )}
        placeholder={mixed}
        value={draft ?? (mixed && moving === undefined ? '' : format(moving ?? value))}
        onFocus={(e) =>
          e.currentTarget.setSelectionRange(
            0,
            e.currentTarget.value.replace(/[^+\d.-].*$/, '').length,
          )
        }
        onChange={(e) => setDraft(e.currentTarget.value)}
        onBlur={() => {
          if (draft === undefined) return
          const text = draft
            .trim()
            .replace(/\s*(%|s|db|x|倍)$/i, '')
            .trim()
          commit(text ? Number(text) : NaN)
        }}
        onKeyDown={(e) => {
          e.stopPropagation()
          if (e.key === 'Enter') {
            e.preventDefault()
            e.currentTarget.blur()
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            setDraft(undefined)
            e.currentTarget.select()
          }
        }}
      />
    </div>
  )
}
