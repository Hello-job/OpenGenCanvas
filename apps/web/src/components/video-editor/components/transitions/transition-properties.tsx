import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useSlider } from '@/components/video-editor/hooks/use-slider'
import { maxTransitionDuration, MIN_CLIP_DURATION } from '../../utils/timeline'
import type { TransitionSeam } from '../../utils/transition-seams'
import type { TransitionEditing } from '../../hooks/use-transition-editing'
import { useI18n } from '../../video-editor-context'

export function TransitionProperties({
  seam,
  editing,
}: {
  seam: TransitionSeam
  editing: TransitionEditing
}) {
  const { t } = useI18n()
  const [text, setText] = useState<string>()
  const tr = seam.right.transition!
  const value = tr.requestedDuration ?? tr.duration
  const max = maxTransitionDuration(seam.left, seam.right)
  const min = Math.min(MIN_CLIP_DURATION, max)
  const label = t('videoEditor.transitionDuration')
  const format = (v: number) => Number(v.toFixed(2)) + 's'
  const { trackProps, sliderProps, percent } = useSlider({
    value,
    min,
    max,
    step: 0.01,
    disabled: editing.disabled,
    'aria-label': label,
    formatValueText: format,
    onValueChange: (v) => editing.resize(seam, v, true),
    onValueCommit: (v) => editing.resize(seam, v),
    onValueCancel: editing.cancel,
  })
  return (
    <section
      aria-label={t('videoEditor.transitionProperties')}
      className="edit-transition-panel flex min-h-0 flex-1 flex-col gap-3 overflow-auto bg-surface p-3 text-[0.8125rem]/5 text-foreground antialiased"
    >
      <h2 className="mb-1 px-1 font-normal">{t('videoEditor.transitionProperties')}</h2>
      <div className="grid grid-cols-[minmax(48px,29%)_1fr] items-center gap-y-3">
        <span className="px-1 text-muted-foreground">{t('videoEditor.transitionName')}</span>
        <span className="flex min-h-8 items-center">{t(`videoEditor.transition_${tr.kind}`)}</span>
        <span className="px-1 text-muted-foreground">{t('videoEditor.transitionLength')}</span>
        <div className="flex min-w-0 items-center gap-2">
          <div
            {...trackProps}
            className="relative h-8 min-w-0 flex-1 cursor-pointer touch-none overflow-hidden rounded-lg bg-surface-raised select-none focus-within:ring-2 focus-within:ring-primary"
          >
            <span className="absolute inset-y-0 left-0 bg-field" style={{ width: percent + '%' }} />
            <span
              {...sliderProps}
              className="absolute inset-y-1 w-1 rounded-full bg-secondary outline-none"
              style={{
                left: `clamp(4px, calc(${percent}% - 2px), 100% - 8px)`,
              }}
            />
          </div>
          <Input
            aria-label={label}
            inputMode="decimal"
            disabled={editing.disabled}
            value={text ?? format(value)}
            className="h-8 w-16 shrink-0 rounded-lg border-0 bg-surface-raised px-1 text-center text-[0.8125rem] tabular-nums"
            onFocus={(e) => e.currentTarget.select()}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              const n = Number(text?.trim().replace(/s$/i, ''))
              setText(undefined)
              if (Number.isFinite(n) && n > 0 && n !== value) editing.resize(seam, n)
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.currentTarget.blur()
              } else if (e.key === 'Escape') {
                e.preventDefault()
                e.stopPropagation()
                setText(undefined)
              }
            }}
          />
        </div>
      </div>
    </section>
  )
}
