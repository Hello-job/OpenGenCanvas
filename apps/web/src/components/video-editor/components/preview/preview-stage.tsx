import { useEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { videoBounds } from '../../utils/preview-geometry'
import { editTextBounds } from '../../rendering/draw-text'
import { useI18n } from '../../video-editor-context'
import { visualLayers } from '../../utils/timeline-tracks'
import { EditPreview } from './edit-preview'
import { FullscreenControls, type FullscreenActions } from './fullscreen-controls'
import { PreviewTextToolbar } from './preview-text-toolbar'
import { PreviewTextInput } from './preview-text-input'
import { PreviewSelection } from './preview-selection'
import {
  clipDuration,
  clipHidden,
  previewDuration,
  projectSize,
  EDIT_FRAME_RATE,
} from '../../utils/timeline'
import type { EditClip, VideoEditDocument } from '../../types'

export function PreviewStage({
  doc,
  selected,
  editing,
  onEditText,
  time,
  seekRequest,
  skimTime,
  playing,
  playbackEnd,
  previewMuted,
  previewVolume,
  disabled,
  stageRef,
  fullscreenControls,
  onTime,
  onPlaybackFrame,
  onStop,
  onError,
  onSelect,
  onChange,
}: {
  doc: VideoEditDocument
  selected: string | null
  editing?: string
  onEditText: (id?: string) => void
  time: number
  seekRequest: { time: number }
  skimTime?: number
  playing: boolean
  playbackEnd?: number
  previewMuted: boolean
  previewVolume?: number
  disabled: boolean
  fullscreenControls?: FullscreenActions
  stageRef: RefObject<HTMLDivElement | null>
  onTime: (time: number) => void
  onPlaybackFrame?: (time: number) => void
  onStop: () => void
  onError: () => void
  onSelect?: (id: string) => void
  onChange: (clip: EditClip) => void
}) {
  const { t } = useI18n()
  const container = useRef<HTMLDivElement>(null)
  const [available, setAvailable] = useState({ width: 1, height: 1 })
  const [draft, setDraft] = useState<EditClip | null>(null)
  const selectionLayers = useMemo(
    () =>
      visualLayers(doc).flatMap<EditClip>((layer) => (layer.kind === 'color' ? [] : layer.clips)),
    [doc],
  )
  const source = projectSize(doc)
  useEffect(() => {
    const element = container.current
    if (!element) return
    const measure = () =>
      setAvailable({
        width: element.clientWidth,
        height: element.clientHeight,
      })
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    measure()
    return () => observer.disconnect()
  }, [])
  const scale = Math.min(available.width / source.width, available.height / source.height)
  const width = Math.max(1, source.width * scale)
  const height = Math.max(1, source.height * scale)
  const clip = doc.clips.find((c) => c.id === selected)
  const activeDraft = draft && clip?.id === draft.id ? draft : null
  const inline = clip?.kind === 'text' && editing === clip.id && !disabled
  const previewLayer = inline ? { ...clip, hidden: true } : activeDraft
  const previewDoc = previewLayer
    ? {
        ...doc,
        clips: doc.clips.map((c) => (c.id === previewLayer.id ? previewLayer : c)),
      }
    : doc
  const renderTime = Math.min(
    time,
    Math.max(0, previewDuration(doc) - 1 / (doc.frameRate ?? EDIT_FRAME_RATE)),
  )
  return (
    <div
      ref={stageRef}
      tabIndex={fullscreenControls ? -1 : undefined}
      className="edit-preview-stage relative flex h-full min-h-0 min-w-0 flex-1 items-center justify-center p-3 md:px-16 md:py-6"
    >
      <div
        ref={container}
        className="relative flex h-full w-full min-w-0 items-center justify-center"
      >
        <div className="relative shrink-0 overflow-clip" style={{ width, height }}>
          <EditPreview
            doc={previewDoc}
            time={time}
            scrubbing={skimTime !== undefined}
            seekRequest={skimTime === undefined ? seekRequest : undefined}
            playing={playing}
            playbackEnd={playbackEnd}
            previewMuted={previewMuted}
            previewVolume={previewVolume}
            onTime={onTime}
            onPlaybackFrame={onPlaybackFrame}
            onStop={onStop}
            onError={onError}
          />
          <div className="edit-selection-layers">
            {selectionLayers
              .filter(
                (c) =>
                  c.kind !== 'audio' &&
                  !clipHidden(doc, c) &&
                  renderTime >= c.start &&
                  renderTime < c.start + clipDuration(c),
              )
              .map((c) => {
                if (inline && c.id === editing && c.kind === 'text')
                  return (
                    <PreviewTextInput
                      key={c.id}
                      clip={c}
                      width={width}
                      height={height}
                      onFinish={(text) => {
                        onEditText(undefined)
                        if (text !== undefined && text !== c.text) onChange({ ...c, text })
                      }}
                    />
                  )
                if (selected === c.id)
                  return (
                    <PreviewSelection
                      key={c.id}
                      clip={activeDraft ?? c}
                      width={width}
                      height={height}
                      disabled={disabled}
                      onEditText={
                        c.kind === 'text'
                          ? () => {
                              onStop()
                              onEditText(c.id)
                            }
                          : undefined
                      }
                      onDraft={setDraft}
                      onCommit={onChange}
                      onStop={onStop}
                    />
                  )
                if (!onSelect) return null
                const b =
                  c.kind === 'text'
                    ? editTextBounds(c, width, height)
                    : videoBounds(c, width, height)
                return (
                  <Button
                    key={c.id}
                    variant="ghost"
                    disabled={disabled}
                    aria-label={t('videoEditor.selectLayer', {
                      name: c.kind === 'text' ? c.text : c.source.label,
                    })}
                    className="absolute rounded-none p-0 hover:bg-transparent active:bg-transparent"
                    style={{
                      left: b.x,
                      top: b.y,
                      width: b.width,
                      height: b.height,
                    }}
                    onClick={(event) => {
                      if (c.kind === 'text' && event.detail === 2) onEditText(c.id)
                      onStop()
                      onSelect(c.id)
                    }}
                  />
                )
              })}
          </div>
        </div>
        {!disabled &&
          !playing &&
          !inline &&
          clip?.kind === 'text' &&
          !clipHidden(doc, clip) &&
          renderTime >= clip.start &&
          renderTime < clip.start + clip.duration && (
            <PreviewTextToolbar
              key={clip.id}
              clip={activeDraft?.kind === 'text' ? activeDraft : clip}
              frame={{ width, height }}
              available={available}
              onChange={onChange}
            />
          )}
      </div>
      {fullscreenControls && (
        <FullscreenControls
          {...fullscreenControls}
          doc={doc}
          stageRef={stageRef}
          time={time}
          playing={playing}
        />
      )}
    </div>
  )
}
