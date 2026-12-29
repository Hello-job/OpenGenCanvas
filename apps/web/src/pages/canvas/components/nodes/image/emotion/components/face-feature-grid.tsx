import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { imageToolLabel as t } from '@/pages/canvas/components/nodes/image/tool-labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { FaceFeaturePreset } from '../types'
import { portraitSpriteUrl } from '@/pages/canvas/components/nodes/image/emotion/portrait-sprites'

export function FaceFeatureGrid<Id extends string>({
  kind,
  presets,
  selectedId,
  disabled,
  onChange,
}: {
  kind: 'gaze' | 'mouth'
  presets: FaceFeaturePreset<Id>[]
  selectedId: Id | null
  disabled: boolean
  onChange: (value: Id) => void
}) {
  const selectedIndex = presets.findIndex((item) => item.id === selectedId)
  return (
    <div
      role="radiogroup"
      tabIndex={-1}
      aria-label={t(`canvas.emotion.tabs.${kind}`)}
      data-face-feature-grid={kind}
      className="grid aspect-square grid-cols-3 grid-rows-3 gap-x-2 gap-y-3 bg-panel"
      onKeyDown={(event) => {
        let column = Math.max(0, selectedIndex) % 3
        let row = Math.floor(Math.max(0, selectedIndex) / 3)
        switch (event.key) {
          case 'ArrowLeft':
            column--
            break
          case 'ArrowRight':
            column++
            break
          case 'ArrowUp':
            row--
            break
          case 'ArrowDown':
            row++
            break
          case 'Home':
            column = 0
            row = 0
            break
          case 'End':
            column = 2
            row = 2
            break
          default:
            return
        }
        event.preventDefault()
        if (disabled) return
        const next = Math.max(0, Math.min(2, row)) * 3 + Math.max(0, Math.min(2, column))
        onChange(presets[next].id)
        event.currentTarget.querySelectorAll<HTMLButtonElement>('button').item(next)?.focus()
      }}
    >
      {presets.map((preset, index) => {
        const active = selectedId === preset.id
        return (
          <Button
            key={preset.id}
            variant="ghost"
            disabled={disabled}
            aria-label={t(preset.labelKey)}
            data-face-preset={preset.id}
            role="radio"
            aria-checked={active}
            tabIndex={index === Math.max(0, selectedIndex) ? 0 : -1}
            title={t(preset.labelKey)}
            className={cn(
              'group relative grid h-auto min-h-0 min-w-0 grid-rows-[minmax(0,1fr)_auto] justify-items-center gap-0 rounded-content bg-transparent p-0 pt-1 hover:bg-transparent active:bg-transparent',
              active
                ? 'text-foreground hover:text-foreground'
                : 'text-muted-foreground hover:text-soft',
            )}
            onClick={() => onChange(preset.id)}
          >
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none absolute inset-x-0 top-0 bottom-2 rounded-content border',
                active ? 'border-foreground-secondary' : 'border-transparent',
              )}
            />
            <span
              aria-hidden="true"
              className={cn(
                'pointer-events-none relative block aspect-square h-full max-w-full bg-no-repeat transition-opacity duration-150 group-active:opacity-80 motion-reduce:transition-none',
                active ? 'opacity-100' : 'opacity-50 group-hover:opacity-80',
              )}
              style={{
                backgroundImage: `url(${portraitSpriteUrl(kind)})`,
                backgroundSize: '300% 300%',
                backgroundPosition: `${(index % 3) * 50}% ${Math.floor(index / 3) * 50}%`,
              }}
            />
            <span className="relative max-w-full truncate bg-panel px-1 text-center text-sm leading-4">
              {t(preset.labelKey)}
            </span>
          </Button>
        )
      })}
    </div>
  )
}
