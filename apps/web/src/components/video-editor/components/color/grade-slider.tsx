import { useRef, useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { BubbleSlider } from '@/components/video-editor/components/controls/range-slider-bubble'
import { snapSliderValue } from '@/components/video-editor/hooks/use-slider'
import { cn } from '@opengencanvas/ui/lib/utils'

export function GradeSlider({
  label,
  name,
  value,
  min,
  disabled,
  gradient,
  resetValue = 0,
  onPreview,
  onCommit,
}: {
  label: string
  name: string
  value: number
  min: number
  disabled: boolean
  gradient?: string
  resetValue?: number
  onPreview: (value: number | null) => void
  onCommit: (value: number) => void
}) {
  const [draft, setDraft] = useState<string | null>(null)
  const cancelDrag = useRef<() => boolean>(null)
  const parse = (text: string) => (text === '' ? null : snapSliderValue(Number(text), min, 100, 1))
  const reset = () => {
    setDraft(null)
    onPreview(null)
  }
  const commit = (next: number | null) => {
    if (!disabled && next !== null && next !== value) onCommit(next)
    reset()
  }
  return (
    <div
      role="presentation"
      data-grade-editing={draft !== null || undefined}
      className="text-xs font-normal"
      onDoubleClick={() => {
        if (!disabled) commit(resetValue)
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Escape') return
        const cancelled = cancelDrag.current?.()
        if (!cancelled && draft === null) return
        event.preventDefault()
        event.stopPropagation()
        if (!cancelled) reset()
      }}
    >
      <div className="flex h-6 items-center justify-between gap-2">
        <span className={cn('min-w-0 truncate', disabled && 'opacity-50')}>{label}</span>
        <Input
          type="number"
          aria-label={name}
          min={min}
          max={100}
          step={1}
          disabled={disabled}
          value={draft ?? value}
          className="h-6 w-14 [appearance:textfield] border-0 bg-transparent px-0 py-0 text-right text-xs font-normal text-muted-foreground tabular-nums hover:bg-surface-hover focus-visible:ring-2 focus-visible:ring-primary [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none"
          onChange={(event) => {
            const text = event.currentTarget.value
            setDraft(text)
            onPreview(parse(text))
          }}
          onBlur={() => {
            if (draft !== null) commit(parse(draft))
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault()
              event.currentTarget.blur()
            }
          }}
        />
      </div>
      <BubbleSlider
        size="sm"
        tone="contrast"
        className="px-4"
        aria-label={name}
        value={draft === null ? value : (parse(draft) ?? value)}
        min={min}
        max={100}
        step={1}
        disabled={disabled}
        fillOrigin={min < 0 ? 'center' : 'start'}
        gradient={gradient}
        cancelDragRef={cancelDrag}
        onValueChange={(next) => {
          setDraft(String(next))
          onPreview(next)
        }}
        onValueCommit={commit}
        onValueCancel={reset}
      />
    </div>
  )
}
