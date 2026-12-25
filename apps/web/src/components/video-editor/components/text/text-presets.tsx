import { useState } from 'react'
import { Button } from '../controls/drag-button'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/video-editor/components/controls/tabs'
import { titlePresets, subtitlePresets, type TitleStyle } from '../../utils/text-preset-styles'
import { useI18n } from '../../video-editor-context'

export function TextPresets({
  subtitles = false,
  selected,
  disabled,
  onChoose,
  onDragPreset,
  className,
}: {
  subtitles?: boolean
  selected?: string
  disabled: boolean
  onChoose: (style: TitleStyle) => void
  onDragPreset?: (event: React.DragEvent<HTMLButtonElement>, id: string) => void
  className?: string
}) {
  const { t } = useI18n()
  const [category, setCategory] = useState('all')
  const presets = subtitles ? subtitlePresets : titlePresets
  const categories = subtitles ? ['all', 'basic', 'film', 'lifestyle'] : ['all', 'basic', 'cinema']
  return (
    <Tabs value={category} onValueChange={setCategory} variant="segment" className={className}>
      <TabsList
        aria-label={t('videoEditor.stylePresets')}
        className="flex w-full gap-1.5 overflow-x-auto rounded-none bg-transparent p-0"
      >
        {categories.map((key) => (
          <TabsTrigger
            key={key}
            value={key}
            className="h-8 min-w-[60px] justify-center px-3.5 text-[0.8125rem] font-normal text-muted-foreground hover:text-foreground aria-selected:text-foreground"
            indicatorClassName="bg-surface-raised"
          >
            {t('videoEditor.category_' + key)}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent key={category} value={category} className="mt-3 grid grid-cols-2 gap-2">
        {presets
          .filter((item) => category === 'all' || item.category === category)
          .map(({ id, style }) => {
            const label = t('videoEditor.preset_' + id)
            return (
              <Button
                key={id}
                data-subtitle-preset={subtitles ? id : undefined}
                data-text-preset={!subtitles ? id : undefined}
                aria-label={label}
                title={label}
                aria-pressed={selected === id}
                disabled={disabled}
                draggable={Boolean(onDragPreset) && !disabled}
                onDragStart={(event) => onDragPreset?.(event, id)}
                variant="ghost"
                onClick={() => onChoose({ ...style, presetId: id })}
                className="flex h-auto min-h-[125px] min-w-0 flex-col gap-0 rounded-xl border border-border bg-transparent p-px text-[0.8125rem] text-foreground hover:border-muted-foreground hover:bg-transparent aria-pressed:border-white [&[draggable=true]]:cursor-grab"
              >
                <span aria-hidden="true" className="w-full px-1 pt-1">
                  <span className="grid aspect-[121/90] w-full place-items-center overflow-hidden rounded-lg bg-field">
                    <span
                      className="max-w-full truncate px-2"
                      style={{
                        fontFamily: style.fontFamily,
                        transform: id === 'ad' ? 'scaleX(0.8)' : undefined,
                        letterSpacing: ((style.letterSpacing ?? 0) * 13) / style.fontSize,
                        fontWeight: style.fontWeight,
                        fontStyle: style.italic ? 'italic' : undefined,
                        color: style.wordHighlight ? style.highlightColor : style.color,
                        backgroundColor: style.wordHighlight
                          ? style.highlightBackground
                          : undefined,
                        ...(style.backgroundOpacity
                          ? {
                              backgroundColor: `color-mix(in srgb, ${style.backgroundColor} ${style.backgroundOpacity}%, transparent)`,
                            }
                          : {}),
                      }}
                    >
                      {label}
                    </span>
                  </span>
                </span>
                <span className="block h-7 w-full truncate px-2 text-center leading-7 font-medium">
                  {label}
                </span>
              </Button>
            )
          })}
      </TabsContent>
    </Tabs>
  )
}
