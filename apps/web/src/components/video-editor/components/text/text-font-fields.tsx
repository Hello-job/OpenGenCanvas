import { useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/video-editor/components/controls/select'
import { TEXT_FONTS, type TextClip } from '../../types'
import { useTextChanges, useI18n } from '../../video-editor-context'

export function TextFontFields({
  compact = false,
  clip,
  disabled,
  onChange,
}: {
  compact?: boolean
  clip: TextClip
  disabled: boolean
  onChange: (clip: TextClip) => void
}) {
  const { t } = useI18n()
  const { change, mixed, placeholder } = useTextChanges(onChange)
  const [query, setQuery] = useState('')
  const fontLabel = (font: (typeof TEXT_FONTS)[number]) =>
    ['sans-serif', 'serif', 'monospace', 'system-ui'].includes(font)
      ? t('videoEditor.font_' + font)
      : font
  const family = clip.fontFamily ?? 'sans-serif'
  const weight = clip.fontWeight ?? (clip.bold === false ? 400 : 600)
  return (
    <div className={compact ? 'flex min-w-[172px] items-center gap-1' : 'contents'}>
      <div
        className={
          compact
            ? 'min-w-0 flex-1'
            : 'flex h-8 items-center justify-between gap-2 rounded-lg bg-surface-raised pl-2 text-muted-foreground'
        }
      >
        {!compact && t('videoEditor.fontFamily')}
        <Select
          value={mixed('fontFamily') ? '' : family}
          disabled={disabled}
          onOpenChange={() => setQuery('')}
          onValueChange={(value) => {
            const font = TEXT_FONTS.find((item) => item === value)
            if (font) change({ ...clip, fontFamily: font }, 'fontFamily')
          }}
        >
          <SelectTrigger
            aria-label={t('videoEditor.fontFamily')}
            className={
              compact
                ? 'h-8 w-full border-0 bg-transparent px-1'
                : 'h-8 w-auto max-w-2/3 border-0 bg-transparent text-foreground'
            }
            style={{ fontFamily: family }}
          >
            <SelectValue placeholder={placeholder}>{fontLabel(family)}</SelectValue>
          </SelectTrigger>
          <SelectContent align="end">
            <Input
              type="search"
              aria-label={t('videoEditor.searchFonts')}
              placeholder={t('videoEditor.searchFonts')}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key !== 'Escape') e.stopPropagation()
              }}
            />
            {TEXT_FONTS.filter((font) =>
              (fontLabel(font) + ' ' + font).toLowerCase().includes(query.trim().toLowerCase()),
            ).map((font) => (
              <SelectItem key={font} value={font} style={{ fontFamily: font }}>
                {fontLabel(font)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>
      <div
        className={
          compact
            ? 'shrink-0'
            : 'flex h-8 items-center justify-between gap-2 rounded-lg bg-surface-raised pl-2 text-muted-foreground'
        }
      >
        {!compact && t('videoEditor.fontWeight')}
        <Select
          value={mixed('fontWeight') ? '' : String(weight)}
          disabled={disabled}
          onValueChange={(value) => change({ ...clip, fontWeight: Number(value) }, 'fontWeight')}
        >
          <SelectTrigger
            aria-label={t('videoEditor.fontWeight')}
            className="h-8 w-auto border-0 bg-transparent px-1 text-foreground"
          >
            <SelectValue placeholder={placeholder} />
          </SelectTrigger>
          <SelectContent align="end">
            {Array.from(new Set([100, 200, 300, 400, 500, 600, 700, 800, 900, weight]))
              .sort((a, b) => a - b)
              .map((n) => (
                <SelectItem key={n} value={String(n)} style={{ fontWeight: n }}>
                  {n}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
      </div>
    </div>
  )
}
