import { useState, useRef, type ReactNode } from 'react'
import {
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@/components/video-editor/components/controls/tabs'
import { TextPresets } from './text-presets'
import type { TitleStyle } from '../../utils/text-preset-styles'
import { ArrowDown, ArrowUp, GripVertical, Plus, Type } from 'lucide-react'
import { Button } from '../controls/drag-button'
import { formatClock } from '../../utils/timeline'
import { EditIconButton } from '../controls/edit-icon-button'
import { moveTextTrack, nextTextSlot, textInsertEnd, textTracks } from '../../utils/text-tracks'
import type { VideoEditDocument } from '../../types'
import { useI18n } from '../../video-editor-context'

import { TextPresetDrag } from './text-preset-drag'
import { textPresetDragType } from './text-preset-drop'
const dragType = 'application/x-video-editor-text-track'

export function EditTextPanel({
  doc,
  time,
  onCommit,
  disabled,
  onAdd,
  onSelect,
  zoom,
  selected,
  properties,
  onChoose,
}: {
  doc: VideoEditDocument
  time: number
  onCommit: (doc: VideoEditDocument) => void
  disabled: boolean
  onAdd: () => void
  zoom: number
  selected?: string
  properties?: ReactNode
  onChoose: (style: TitleStyle) => void
  onSelect: (id: string, start: number) => void
}) {
  const { t } = useI18n()
  const [drag, setDrag] = useState<{
    id: string
    x: number
    y: number
    width: number
  }>()
  const image = useRef<HTMLSpanElement>(null)
  const tracks = textTracks(doc)
  const duration = textInsertEnd(doc, time)
  return (
    <Tabs
      defaultValue={properties ? 'style' : 'presets'}
      variant="underline"
      className="edit-text-panel flex min-h-0 flex-1 flex-col bg-surface antialiased"
    >
      <TabsList className="h-11 shrink-0 gap-4 border-border px-4">
        {(['presets', 'style'] as const).map((tab) => (
          <TabsTrigger
            key={tab}
            value={tab}
            disabled={tab === 'style' && !properties}
            indicatorClassName="bottom-0 bg-white"
            className="min-h-[43px] px-[7px] py-0 text-[0.8125rem] font-normal text-muted-foreground aria-selected:font-medium aria-selected:text-foreground"
          >
            {t(tab === 'presets' ? 'videoEditor.textPresets' : 'videoEditor.textStyle')}
          </TabsTrigger>
        ))}
      </TabsList>
      <TabsContent value="style" className="mt-0 min-h-0 flex-1">
        {properties}
      </TabsContent>
      <TabsContent value="presets" className="mt-0 min-h-0 flex-1 overflow-y-auto px-3 pt-2 pb-3">
        <span
          ref={image}
          aria-hidden="true"
          className="pointer-events-none fixed top-0 left-0 size-px"
        />
        {drag && <TextPresetDrag id={drag.id} start={drag} zoom={zoom} />}
        <div onDragEnd={() => setDrag(undefined)}>
          <TextPresets
            disabled={disabled}
            selected={selected}
            onChoose={onChoose}
            onDragPreset={(event, id) => {
              event.stopPropagation()
              event.dataTransfer.effectAllowed = 'copy'
              event.dataTransfer.setData(textPresetDragType, id)
              if (image.current) event.dataTransfer.setDragImage?.(image.current, 0, 0)
              setDrag({
                id,
                x: event.clientX,
                y: event.clientY,
                width: event.currentTarget.offsetWidth,
              })
            }}
          />
        </div>
        <Button
          className="my-3 w-full"
          size="sm"
          variant="outline"
          disabled={disabled}
          onClick={onAdd}
        >
          <Plus aria-hidden="true" className="size-4" />
          {t('videoEditor.addText')}
        </Button>
        {tracks.map(({ id, clips }, index) => {
          const slot = nextTextSlot(clips, time, duration)
          return (
            <section
              key={id}
              className="mb-2 rounded-control border border-border p-1"
              draggable={!disabled && tracks.length > 1}
              onDragStart={(event) => {
                event.dataTransfer.setData(dragType, id)
                event.dataTransfer.effectAllowed = 'move'
              }}
              onDragOver={(event) => {
                if (!disabled && event.dataTransfer.types.includes(dragType)) event.preventDefault()
              }}
              onDrop={(event) => {
                if (disabled || !event.dataTransfer.types.includes(dragType)) return
                event.preventDefault()
                event.stopPropagation()
                onCommit(moveTextTrack(doc, event.dataTransfer.getData(dragType), id))
              }}
            >
              <header className="flex items-center gap-1 px-1">
                {tracks.length > 1 && (
                  <GripVertical
                    className="size-4 cursor-grab text-muted-foreground"
                    aria-hidden="true"
                  />
                )}
                <h3 className="min-w-0 flex-1 truncate font-medium">
                  {t('videoEditor.textTrackIndex', { index: index + 1 })}
                </h3>
                {tracks.length > 1 && (
                  <>
                    <EditIconButton
                      label="moveTextTrackUp"
                      icon={ArrowUp}
                      disabled={disabled || index === 0}
                      onClick={() => onCommit(moveTextTrack(doc, id, tracks[index - 1].id))}
                    />
                    <EditIconButton
                      label="moveTextTrackDown"
                      icon={ArrowDown}
                      disabled={disabled || index === tracks.length - 1}
                      onClick={() => onCommit(moveTextTrack(doc, id, tracks[index + 1].id))}
                    />
                  </>
                )}
                <EditIconButton
                  label="addToTextTrack"
                  icon={Plus}
                  disabled={disabled || !slot.available}
                  onClick={() => {
                    const template =
                      [...clips].reverse().find((clip) => clip.start <= slot.start) ?? clips[0]
                    const next = {
                      ...template,
                      id: crypto.randomUUID(),
                      trackId: id,
                      text: t('videoEditor.defaultText'),
                      start: slot.start,
                      duration: Math.min(3, slot.end - slot.start),
                    }
                    onCommit({ ...doc, clips: [...doc.clips, next] })
                    onSelect(next.id, next.start)
                  }}
                />
              </header>
              {clips.map((clip) => (
                <Button
                  key={clip.id}
                  variant="ghost"
                  onClick={() => onSelect(clip.id, clip.start)}
                  className="w-full min-w-0 justify-start"
                >
                  <Type aria-hidden="true" className="size-4 shrink-0" />
                  <span className="flex-1 truncate text-left">{clip.text}</span>
                  <span className="shrink-0 text-muted-foreground tabular-nums">
                    {formatClock(clip.start)}
                  </span>
                </Button>
              ))}
            </section>
          )
        })}
      </TabsContent>
    </Tabs>
  )
}
