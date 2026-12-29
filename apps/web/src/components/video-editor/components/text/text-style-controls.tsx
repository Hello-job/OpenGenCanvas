import { useRef, useState, type ReactNode } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import { cn } from '@opengencanvas/ui/lib/utils'
import { TextStyleLibrary } from './text-style-library'
import { TextContentField } from './text-content-field'
import { TextColorField } from './text-color-field'
import { TextAnimationControls } from './text-animation-controls'
import { TextStyleNumber } from './text-style-number'
import { SubtitleStyleControls } from '../subtitles/subtitle-style-controls'
import { useI18n, useTextChanges } from '../../video-editor-context'
import type { TitleStyle } from '../../utils/text-preset-styles'
import type { TextClip } from '../../types'

export function TextStyleControls({
  clip,
  disabled,
  onChange,
  onApplyAll,
  projectWidth,
  projectHeight,
  batch,
  mixedText,
  onChoose,
  children,
}: {
  clip: TextClip
  disabled: boolean
  onChange: (clip: TextClip) => void
  onApplyAll?: () => void
  projectWidth: number
  projectHeight: number
  batch?: boolean
  mixedText?: boolean
  onChoose?: (style: TitleStyle) => void
  children?: ReactNode
}) {
  const { t } = useI18n()
  const { mixed, change, placeholder } = useTextChanges(onChange)
  const mixedHighlight = mixed('wordHighlight')
  const [active, setActive] = useState('textTypeSection')
  const nav = useRef<HTMLDivElement>(null)
  const sections = useRef(new Map<string, HTMLElement>())
  const props = { clip, disabled, onChange }
  const highlight = (
    <>
      <label className="flex h-8 items-center justify-between px-2">
        {t('videoEditor.wordHighlight')}
        {mixedHighlight && (
          <span className="mr-2 ml-auto text-muted-foreground">{placeholder}</span>
        )}
        <Switch
          checked={!mixedHighlight && !!clip.wordHighlight}
          disabled={disabled}
          onCheckedChange={(wordHighlight) => change({ ...clip, wordHighlight }, 'wordHighlight')}
        />
      </label>
      <TextColorField {...props} field="highlightColor" alpha="highlightOpacity" />
      <TextColorField {...props} field="highlightBackground" alpha="highlightBackgroundOpacity" />
    </>
  )
  const panels: Record<string, ReactNode> = {
    textTypeSection: <SubtitleStyleControls {...props} />,
    background: (
      <>
        <TextColorField {...props} field="backgroundColor" alpha="backgroundOpacity" />
        {(['backgroundRadius', 'backgroundBlur'] as const).map((key) => (
          <TextStyleNumber
            key={key}
            label={key}
            value={clip[key] ?? 0}
            min={0}
            max={key === 'backgroundRadius' ? 100 : 50}
            step={1}
            unit="px"
            disabled={disabled}
            change={(n) => ({ ...clip, [key]: n })}
            onChange={onChange}
          />
        ))}
      </>
    ),
    ...(clip.textType === 'subtitle' || clip.wordHighlight || mixedHighlight
      ? { textHighlight: highlight }
      : {}),
    textAnimation: <TextAnimationControls {...props} />,
    textLayout: (
      <>
        <div className="grid grid-cols-2 gap-2">
          {(
            [
              ['x', projectWidth],
              ['y', projectHeight],
            ] as const
          ).map(([axis, size]) => (
            <TextStyleNumber
              key={axis}
              label={axis === 'x' ? 'positionX' : 'positionY'}
              displayLabel={axis.toUpperCase()}
              value={(clip[axis] - 0.5) * size}
              min={-size}
              max={size}
              step={1}
              unit="px"
              disabled={disabled}
              change={(n) => ({ ...clip, [axis]: 0.5 + n / size })}
              onChange={onChange}
            />
          ))}
        </div>
        <TextStyleNumber
          label="maxWidth"
          value={clip.maxWidth ?? 95}
          min={1}
          max={100}
          step={1}
          unit="%"
          disabled={disabled}
          change={(maxWidth) => ({ ...clip, maxWidth })}
          onChange={onChange}
        />
        <TextStyleNumber
          label="textScale"
          value={clip.textScale ?? 100}
          min={5}
          max={1000}
          step={1}
          unit="%"
          disabled={disabled}
          change={(textScale) => ({ ...clip, textScale })}
          onChange={onChange}
        />
        {!clip.textType && !clip.wordHighlight && !mixedHighlight && (
          <label className="flex h-8 items-center justify-between px-2">
            {t('videoEditor.wordHighlight')}
            <Switch
              disabled={disabled}
              checked={false}
              onCheckedChange={() => onChange({ ...clip, wordHighlight: true })}
            />
          </label>
        )}
        {children}
      </>
    ),
  }
  const keys = Object.keys(panels)
  return (
    <div className="edit-text-style flex h-full min-h-0 flex-col text-[0.8125rem]">
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3 pt-1 pb-3"
        onScroll={(event) => {
          const el = event.currentTarget
          const edge = (nav.current?.getBoundingClientRect().bottom ?? 0) + 16
          let key = keys[0]
          for (const [name, node] of sections.current)
            if (node.getBoundingClientRect().top <= edge) key = name
          if (el.scrollTop + el.clientHeight >= el.scrollHeight - 1) key = keys[keys.length - 1]
          setActive(key)
        }}
      >
        <TextContentField {...props} mixed={mixedText} />
        <TextStyleLibrary {...props} onChoose={onChoose} />
        <div ref={nav} className="sticky top-0 z-10 bg-surface pt-3 pb-2">
          <div className="flex gap-0.5 rounded-lg bg-field p-0.5">
            {keys.map((key) => (
              <Button
                key={key}
                aria-pressed={active === key}
                variant="ghost"
                className={cn(
                  'h-8 min-w-0 flex-1 truncate rounded-lg border border-transparent px-1 text-xs font-normal text-muted-foreground',
                  active === key && 'border-border-strong bg-secondary text-foreground',
                )}
                onClick={() => {
                  setActive(key)
                  sections.current.get(key)?.scrollIntoView({
                    block: 'start',
                    behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
                      ? 'auto'
                      : 'smooth',
                  })
                }}
              >
                {t('videoEditor.' + key)}
              </Button>
            ))}
          </div>
        </div>
        {keys.map((key) => (
          <section
            key={key}
            ref={(node) => {
              if (node) sections.current.set(key, node)
              else sections.current.delete(key)
            }}
            className="flex scroll-mt-14 flex-col gap-2 border-b border-border py-3 last:border-0"
          >
            <h3 className="px-1 font-medium">{t('videoEditor.' + key)}</h3>
            {panels[key]}
          </section>
        ))}
      </div>
      {!batch && (
        <footer className="shrink-0 border-t border-border p-3">
          <Button
            variant="outline"
            className="h-8 w-full rounded-lg bg-transparent text-[0.8125rem] font-normal"
            disabled={disabled || !onApplyAll}
            onClick={onApplyAll}
          >
            {t(
              clip.textType === 'subtitle'
                ? 'videoEditor.applyTrackSubtitles'
                : 'videoEditor.applyAllText',
            )}
          </Button>
        </footer>
      )}
    </div>
  )
}
