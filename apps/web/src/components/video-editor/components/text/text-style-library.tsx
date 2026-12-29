import { useState } from 'react'
import { SlidersVertical } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { TextPresets } from './text-presets'
import { titlePresets, subtitlePresets } from '../../utils/text-preset-styles'
import type { TitleStyle } from '../../utils/text-preset-styles'
import type { TextClip } from '../../types'
import { useTextChanges, useI18n } from '../../video-editor-context'

export function TextStyleLibrary({
  onChoose,
  clip,
  disabled,
  onChange,
}: {
  onChoose?: (style: TitleStyle) => void
  clip: TextClip
  disabled: boolean
  onChange: (clip: TextClip) => void
}) {
  const { t } = useI18n()
  const [open, setOpen] = useState(false)
  const subtitles = clip.textType === 'subtitle'
  const presets = subtitles ? subtitlePresets : titlePresets
  const preset = presets.find((item) => item.id === clip.presetId) ?? presets[0]
  const { mixed, placeholder } = useTextChanges(onChange)
  const name = mixed('presetId') ? placeholder : t('videoEditor.preset_' + preset.id)
  return (
    <>
      <Button
        variant="outline"
        className="mt-3 h-[46px] w-full justify-start gap-3 rounded-[10px] bg-transparent pr-3 pl-[7px] text-xs"
        aria-label={t('videoEditor.stylePresets')}
        aria-expanded={open}
        disabled={disabled}
        onClick={() => setOpen(!open)}
      >
        <span
          className="grid h-8 w-[43px] place-items-center overflow-hidden rounded bg-field text-[9px]"
          aria-hidden="true"
          style={{
            fontFamily: preset.style.fontFamily,
            fontWeight: preset.style.fontWeight,
            color: preset.style.color,
          }}
        >
          {name}
        </span>
        <span className="flex-1 truncate text-left">{name}</span>
        <SlidersVertical className="size-4" />
      </Button>
      {open && (
        <TextPresets
          className="pt-2"
          subtitles={subtitles}
          selected={mixed('presetId') ? undefined : preset.id}
          disabled={disabled}
          onChoose={onChoose ?? ((style) => onChange({ ...clip, ...style }))}
        />
      )}
    </>
  )
}
