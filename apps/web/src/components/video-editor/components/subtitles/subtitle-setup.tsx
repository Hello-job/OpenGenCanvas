import { useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { TextPresets } from '../text/text-presets'
import { SubtitleEntryDialog } from './subtitle-entry-dialog'
import { subtitlePresets, type TitleStyle } from '../../utils/text-preset-styles'
import { useI18n } from '../../video-editor-context'

export function SubtitleSetup({
  disabled,
  onCreate,
}: {
  disabled: boolean
  onCreate: (text: string, style: TitleStyle) => void
}) {
  const { t } = useI18n()
  const [preset, setPreset] = useState<TitleStyle>({
    ...subtitlePresets[0].style,
    presetId: subtitlePresets[0].id,
  })
  const [open, setOpen] = useState(false)
  return (
    <div className="flex h-full min-h-0 flex-col text-[0.8125rem]">
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <TextPresets
          subtitles
          selected={preset.presetId}
          disabled={false}
          onChoose={setPreset}
          className="p-4"
        />
      </div>
      <div className="shrink-0 border-t border-border p-3">
        <Button
          className="h-8 w-full rounded-lg bg-foreground text-[0.8125rem] font-normal text-background hover:bg-foreground/90"
          disabled={disabled}
          onClick={() => setOpen(true)}
        >
          {t('videoEditor.addManualSubtitle')}
        </Button>
      </div>
      <SubtitleEntryDialog
        open={open}
        onOpenChange={setOpen}
        disabled={disabled}
        onCreate={(text) => onCreate(text, preset)}
      />
    </div>
  )
}
