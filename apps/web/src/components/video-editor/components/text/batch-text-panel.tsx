import { useState } from 'react'
import {
  Tabs,
  TabsList,
  TabsTrigger,
  TabsContent,
} from '@/components/video-editor/components/controls/tabs'
import { TextPresets } from './text-presets'
import { TextStyleControls } from './text-style-controls'
import type { TitleStyle } from '../../utils/text-preset-styles'
import type { TextClip } from '../../types'
import { mixedTextFields } from '../../utils/batch-text'
import { MixedTextContext, useI18n } from '../../video-editor-context'

export function BatchTextPanel({
  selected,
  disabled,
  projectWidth,
  projectHeight,
  onChange,
}: {
  selected: TextClip[]
  disabled: boolean
  projectWidth: number
  projectHeight: number
  onChange: (clip: TextClip, field?: string, preset?: TitleStyle) => void
}) {
  const { t } = useI18n()
  const [tab, setTab] = useState('style')
  const first = selected[0]
  const subtitles = first.textType === 'subtitle'
  const mixed = selected.some((item) => item.text !== first.text)
  const preset = selected.every((item) => item.presetId === first.presetId)
    ? first.presetId
    : undefined
  const choose = (style: TitleStyle) => {
    onChange({ ...first, ...style }, undefined, style)
    setTab('style')
  }
  return (
    <Tabs
      value={tab}
      onValueChange={setTab}
      variant="underline"
      className="edit-text-panel flex min-h-0 flex-1 flex-col bg-surface antialiased"
    >
      <TabsList className="h-11 shrink-0 gap-4 border-border px-4">
        {(['presets', 'style'] as const).map((key) => (
          <TabsTrigger
            key={key}
            value={key}
            indicatorClassName="bottom-0 bg-white"
            className="min-h-[43px] px-[7px] py-0 text-[0.8125rem] font-normal text-muted-foreground aria-selected:font-medium aria-selected:text-foreground"
          >
            {t(key === 'style' ? 'videoEditor.textStyle' : 'videoEditor.stylePresets')}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="presets" className="mt-0 min-h-0 flex-1 overflow-auto px-3 pt-2">
        <TextPresets
          subtitles={subtitles}
          disabled={disabled}
          selected={preset}
          onChoose={choose}
        />
      </TabsContent>
      <TabsContent value="style" className="mt-0 min-h-0 flex-1">
        <MixedTextContext.Provider value={{ fields: mixedTextFields(selected), change: onChange }}>
          <TextStyleControls
            batch
            mixedText={mixed}
            onChoose={choose}
            clip={{
              ...first,
              duration: Math.min(...selected.map((item) => item.duration)),
            }}
            disabled={disabled}
            projectWidth={projectWidth}
            projectHeight={projectHeight}
            onChange={onChange}
          />
        </MixedTextContext.Provider>
      </TabsContent>
    </Tabs>
  )
}
