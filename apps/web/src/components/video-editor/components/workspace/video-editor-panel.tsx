import { placeTracks } from '../../utils/timeline-tracks'
import { createTimelineDraft, type TimelinePreview } from '../../store/timeline-draft'
import { useColorTrack } from '../../hooks/use-color-track'
import { usePreviewFullscreen } from '../../hooks/use-preview-fullscreen'
import {
  startTransition,
  useCallback,
  useImperativeHandle,
  type ComponentProps,
  type Ref,
  useId,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode,
} from 'react'
import { Scan, X } from 'lucide-react'

import { EditBusyOverlay } from './edit-busy-overlay'
import { VideoEditorFeedback } from './video-editor-feedback'
import { TooltipProvider } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { TextPreviewContext, ClipActionsContext, useI18n } from '../../video-editor-context'
import { ProjectSettings } from './project-settings'
import { selectedMedia, updateMediaClips } from '../../utils/media-edits'
import { ClipColorControls, type GradeUpdate } from '../color/clip-color-controls'
import { ClipProperties } from './clip-properties'
import { PreviewStage } from '../preview/preview-stage'
import { timelineScale } from '../../hooks/use-timeline-zoom'
import { EditTimeline } from '../timeline/edit-timeline'
import {
  previewDuration,
  clipDuration,
  clipHidden,
  MIN_CLIP_DURATION,
  projectSize,
} from '../../utils/timeline'
import { handleVideoEditorKeyDown, toggleVideoEditorPlayback } from './video-editor-shortcuts'
import { EditTransport } from '../timeline/edit-transport'
import { EditSourceMenu } from '../media/edit-source-menu'
import { SubtitlePanel } from '../subtitles/subtitle-panel'
import {
  applyTextStyle,
  receivesTextStyle,
  createSubtitle,
  isSubtitle,
  MAX_SUBTITLES,
} from '../../utils/subtitles'
import { EditExportMenu, type ProjectExportActions } from './edit-export-menu'
import { EditIconButton } from '../controls/edit-icon-button'
import { EditPreviewVolume } from '../preview/edit-preview-volume'
import { EditWorkspace, type EditWorkspaceTool } from './edit-workspace'
import type { TitleStyle } from '../../utils/text-preset-styles'
import { dropTextPreset } from '../text/text-preset-drop'
import { nextTextSlot, textInsertEnd, textTracks } from '../../utils/text-tracks'
import { BatchTextPanel } from '../text/batch-text-panel'
import { selectedText, updateSelectedText } from '../../utils/batch-text'
import { EditTextPanel } from '../text/edit-text-panel'
import { TransitionProperties } from '../transitions/transition-properties'
import { useTransitionEditing } from '../../hooks/use-transition-editing'
import { TransitionSidebar } from '../transitions/transition-sidebar'
import type { useVideoEditor } from '../../hooks/use-video-editor'
import type {
  TextClip,
  MediaClip,
  ClipColorAdjustment,
  VideoEditorExportSettings,
  VideoEditDocument,
  VideoEditorProps,
} from '../../types'
import { cn } from '@opengencanvas/ui/lib/utils'
import './video-editor.css'

type PreviewText = (clip?: TextClip, field?: string) => void

// 输入和拖动只刷新预览，提交后再更新素材面板、时间线和工程历史。
function DraftPreview({
  draftRef,
  timelinePreview,
  batch,
  ...props
}: ComponentProps<typeof PreviewStage> & {
  draftRef: Ref<PreviewText>
  timelinePreview: TimelinePreview
  batch?: TextClip[]
}) {
  const [draft, setDraft] = useState<{ clip: TextClip; field?: string }>()
  useImperativeHandle(
    draftRef,
    () => (clip, field) => setDraft(clip ? { clip, field } : undefined),
    [],
  )
  const { scrub, skim } = useSyncExternalStore(
    timelinePreview.subscribe,
    timelinePreview.getSnapshot,
  )
  const skimTime = props.playing ? undefined : (scrub ?? skim)
  let doc = props.doc
  if (draft && batch?.some((c) => c.id === draft.clip.id))
    doc = updateSelectedText(doc, batch, draft.clip, draft.field)
  else if (draft && doc.clips.some((c) => c.id === draft.clip.id))
    doc = {
      ...doc,
      clips: doc.clips.map((c) => (c.id === draft.clip.id ? draft.clip : c)),
    }
  return <PreviewStage {...props} doc={doc} time={skimTime ?? props.time} skimTime={skimTime} />
}

export function VideoEditorPanel({
  session,
  onClose,
  exportActions = [],
  recommendedResolution,
  className,
  onExportComplete,
  exporting = false,
  title,
  projectExport,
  mediaPanel,
  musicPanel,
  mediaStatus,
  mediaPreview,
  onDismissMediaPreview,
}: {
  session: ReturnType<typeof useVideoEditor>
  onClose?: () => void
  exportActions?: VideoEditorProps['exportActions']
  recommendedResolution?: VideoEditorProps['recommendedResolution']
  className?: string
  onExportComplete?: (destination: string) => void
  exporting?: boolean
  title?: string
  projectExport?: ProjectExportActions
  mediaPanel?: ReactNode
  musicPanel?: ReactNode
  mediaStatus?: ReactNode
  mediaPreview?: ReactNode
  onDismissMediaPreview?: () => void
}) {
  const { t } = useI18n()
  const descriptionId = useId()
  const panelRef = useRef<HTMLDivElement>(null)
  const { doc, time, playing, selected, busy } = session
  const playbackFrameRef = useRef<(time: number) => void>(null)
  const draftRef = useRef<PreviewText>(null)
  const previewText = useCallback<PreviewText>((clip, field) => draftRef.current?.(clip, field), [])
  const [gradeDraft, setGradeDraft] = useState<{
    selection: string
    clips: MediaClip[]
  }>()
  const [collapsedTool, setCollapsedTool] = useState<EditWorkspaceTool>()
  const [previewRevision, setPreviewRevision] = useState(0)
  const [editingText, setEditingText] = useState<string>()
  // 只让预览与时间读数订阅临时位置，松手时再写回编辑会话。
  const [timelinePreview] = useState<TimelinePreview>(() =>
    createTimelineDraft<{ skim?: number; scrub?: number }>({}),
  )
  const setSkimTime = useCallback(
    (skim?: number) => {
      const current = timelinePreview.getSnapshot()
      if (current.skim !== skim && current.scrub === undefined) timelinePreview.set({ skim })
    },
    [timelinePreview],
  )
  const [zoom, setZoom] = useState(80)
  const [timelineWidth, setTimelineWidth] = useState(800)
  const [snapping, setSnapping] = useState(true)
  const [previewMuted, setPreviewMuted] = useState(false)
  const [previewVolume, setPreviewVolume] = useState(1)
  const [timelineHeight, setTimelineHeight] = useState<number>()
  const timelineDrag = useRef<{ y: number; height: number } | undefined>(undefined)
  const resizeTimeline = (height: number) => {
    const available = (panelRef.current?.clientHeight ?? 0) - 48
    setTimelineHeight(Math.min(available / 2, Math.max(208, height)))
  }
  const [subtitlesOpen, setSubtitlesOpen] = useState(false)
  const [toolOverride, setToolOverride] = useState<EditWorkspaceTool | 'closed'>()
  const {
    stageRef,
    mode: fullscreenMode,
    toggle: fullscreen,
  } = usePreviewFullscreen(timelinePreview)
  const duration = previewDuration(doc)
  const { width: projectWidth, height: projectHeight } = projectSize(doc)
  const blocking = busy === 'import' || busy === 'separateAudio'
  const clip = doc.clips.find((c) => c.id === selected)
  const showSubtitles = subtitlesOpen || Boolean(clip && isSubtitle(clip))
  const disabled = Boolean(busy) || session.readOnly
  const previewPlaying = playing && !session.missing && !disabled
  const silentPreview = previewMuted || previewVolume === 0
  const togglePreviewMute = () => {
    if (previewVolume === 0) setPreviewVolume(1)
    setPreviewMuted(!silentPreview)
  }
  let defaultTool: EditWorkspaceTool = 'media'
  const titleClip = clip?.kind === 'text' && !isSubtitle(clip) ? clip : undefined
  const batchMedia = selectedMedia(doc.clips, session.selectedIds)
  const propertyClip = batchMedia?.[0] ?? clip
  const batchText = selectedText(doc.clips, session.selectedIds)
  if (batchText) defaultTool = isSubtitle(batchText[0]) ? 'subtitles' : 'text'
  else if (batchMedia) defaultTool = 'properties'
  else if (titleClip) defaultTool = 'text'
  else if (clip) defaultTool = isSubtitle(clip) ? 'subtitles' : 'properties'
  const workspaceTool = toolOverride === 'closed' ? null : (toolOverride ?? defaultTool)
  const activeSidebar = collapsedTool ? null : workspaceTool
  const colors = useColorTrack(session, showColors)
  const transitions = useTransitionEditing(session, showTransitions)
  function showColors() {
    transitions.clear()
    onDismissMediaPreview?.()
    setCollapsedTool(undefined)
    setToolOverride('color')
    panelRef.current?.focus({ preventScroll: true })
  }
  function showTransitions() {
    colors.clear()
    panelRef.current?.focus({ preventScroll: true })
    onDismissMediaPreview?.()
    setCollapsedTool(undefined)
    setToolOverride('properties')
  }
  const closeSidebar = () => {
    colors.cancel()
    setToolOverride('closed')
  }
  const revealText = (item: TextClip) => {
    session.stop()
    setSkimTime(undefined)
    const enter = item.animation?.enter?.duration ?? 0
    if (time < item.start || time >= item.start + item.duration || (enter && time === item.start))
      session.setTime(item.start + Math.min(enter, item.duration / 2))
  }
  const selectClip = (id: string) => {
    const target = doc.clips.find((c) => c.id === id)
    if (target?.kind === 'text') revealText(target)
    colors.clear()
    transitions.clear()
    onDismissMediaPreview?.()
    session.setSelected(id)
    setToolOverride(undefined)
  }
  const seek = (next: number) => {
    transitions.cancel()
    session.stop()
    session.setTime(next)
  }
  const scrubPreview = (scrub?: number) => {
    if (scrub !== undefined && timelinePreview.getSnapshot().scrub === undefined) {
      transitions.cancel()
      session.stop()
    }
    timelinePreview.set({ scrub })
  }
  const togglePlay = () => {
    onDismissMediaPreview?.()
    toggleVideoEditorPlayback(session)
  }
  const addText = (style?: TitleStyle, at = time, row?: string, before?: string) => {
    if (disabled) return
    const target = row ? textTracks(doc).find((track) => track.id === row) : undefined
    const { start, end, available } = nextTextSlot(target?.clips ?? [], at, textInsertEnd(doc, at))
    if (!available) return
    setSubtitlesOpen(false)
    const id = crypto.randomUUID()

    const next: VideoEditDocument = {
      ...doc,
      clips: [
        ...doc.clips,
        {
          id,
          kind: 'text',
          start,
          duration: Math.min(3, end - start),
          ...(target ? { trackId: target.id } : {}),
          text: t('videoEditor.defaultText'),
          fontSize: 48,
          color: '#ffffff',
          x: 0.5,
          y: 0.5,
          ...style,
        },
      ],
    }
    session.commit(before && !target ? placeTracks(next, [id], before) : next)
    selectClip(id)
    seek(start)
  }
  const addSubtitleTrack = (text = t('videoEditor.defaultSubtitle'), style?: TitleStyle) => {
    if (disabled || doc.clips.filter(isSubtitle).length >= MAX_SUBTITLES) return
    const id = crypto.randomUUID()
    const end = textInsertEnd(doc, time)
    const start = Math.min(time, Math.max(0, end - MIN_CLIP_DURATION))
    const cue = {
      ...createSubtitle(id, text, start, Math.min(3, end - start)),
      ...style,
      trackId: id,
    }
    session.commit({ ...doc, clips: [...doc.clips, cue] })
    session.setSelected(id)
    session.setTime(start)
    setSubtitlesOpen(true)
    setToolOverride('subtitles')
  }
  const startExport = async (destination: string, settings: VideoEditorExportSettings) => {
    const result = await session.exportVideo(destination, settings)
    if (result) onExportComplete?.(destination)
  }
  const selectionKey = JSON.stringify(session.selectedIds)
  const gradeSelection = (value?: ClipColorAdjustment, update?: GradeUpdate) => {
    if (!propertyClip || propertyClip.kind !== 'video') return []
    const targets = batchMedia ?? [propertyClip]
    const visible = targets.some((c) => time >= c.start && time < c.start + clipDuration(c))
    if (!visible) seek(propertyClip.start + clipDuration(propertyClip) / 2)
    else if (playing) session.stop()
    return targets.map((c) => ({
      ...c,
      colorAdjustment: update ? update(c.colorAdjustment) : value,
    }))
  }
  const colorControls = propertyClip?.kind === 'video' && (
    <ClipColorControls
      key={selectionKey}
      standalone={false}
      value={propertyClip.colorAdjustment}
      disabled={disabled}
      onPreview={(value, update) =>
        setGradeDraft(
          value ? { selection: selectionKey, clips: gradeSelection(value, update) } : undefined,
        )
      }
      onChange={(value, update) => {
        setGradeDraft(undefined)
        session.commit(updateMediaClips(doc, gradeSelection(value, update)))
      }}
    />
  )
  let displayDoc = transitions.display
  if (gradeDraft?.selection === selectionKey) displayDoc = updateMediaClips(doc, gradeDraft.clips)
  if (colors.display !== doc.colorClips) displayDoc = { ...displayDoc, colorClips: colors.display }
  const volumeControl = (
    <EditPreviewVolume
      volume={previewVolume}
      muted={silentPreview}
      onChange={(volume) => {
        setPreviewVolume(volume)
        if (volume > 0) setPreviewMuted(false)
      }}
      onToggleMute={togglePreviewMute}
    />
  )
  const preview = duration ? (
    <DraftPreview
      draftRef={draftRef}
      editing={editingText}
      onEditText={setEditingText}
      batch={batchText}
      key={previewRevision}
      doc={displayDoc}
      playbackEnd={transitions.playbackEnd}
      selected={selected}
      time={time}
      timelinePreview={timelinePreview}
      seekRequest={session.seekRequest}
      playing={previewPlaying}
      previewMuted={silentPreview}
      previewVolume={previewVolume}
      disabled={disabled}
      stageRef={stageRef}
      fullscreenControls={
        fullscreenMode
          ? {
              volume: volumeControl,
              playDisabled: disabled || session.missing,
              onTogglePlay: togglePlay,
              onExit: () => void fullscreen(),
              onScrub: scrubPreview,
              onSeek: seek,
            }
          : undefined
      }
      onTime={(next) => {
        if (timelinePreview.getSnapshot().scrub !== undefined) return
        if (previewPlaying) startTransition(() => session.reportTime(next))
        else session.setTime(next)
      }}
      onPlaybackFrame={(current) => {
        session.recordPlaybackFrame(current)
        playbackFrameRef.current?.(current)
      }}
      onStop={() => {
        if (transitions.playbackEnd !== undefined) transitions.cancel()
        session.stop()
      }}
      onError={session.previewError}
      onChange={session.updateClip}
      onSelect={selectClip}
    />
  ) : (
    <div className="flex min-w-0 flex-1 items-center justify-center text-placeholder">
      {mediaPanel ? (
        t('videoEditor.emptyPreview')
      ) : (
        <EditSourceMenu session={session} kind="video" empty />
      )}
    </div>
  )
  const properties = (onCloseProperties?: () => void) => (
    <ClipProperties
      clip={propertyClip}
      mediaSelection={batchMedia}
      timelineDuration={duration}
      projectWidth={projectWidth}
      projectHeight={projectHeight}
      disabled={disabled}
      colorControls={colorControls}
      onChange={session.updateClip}
      onApplyTextStyle={
        clip?.kind === 'text' && doc.clips.some((item) => receivesTextStyle(item, clip))
          ? () => session.commit(applyTextStyle(doc, clip))
          : undefined
      }
      onClose={onCloseProperties}
    />
  )
  let sidebar: ReactNode = null
  switch (workspaceTool) {
    case 'music':
      sidebar = musicPanel
      break
    case 'media':
      sidebar = mediaPanel
      break
    case 'subtitles':
      sidebar = (
        <SubtitlePanel session={session} onAddTrack={addSubtitleTrack} onClose={closeSidebar} />
      )
      break
    case 'transitions':
      sidebar = <TransitionSidebar editing={transitions} zoom={zoom} />
      break
    case 'text':
      sidebar = (
        <EditTextPanel
          key={titleClip?.id}
          zoom={zoom}
          selected={titleClip?.presetId}
          properties={titleClip ? properties() : undefined}
          onChoose={addText}
          doc={doc}
          time={time}
          onCommit={session.commit}
          disabled={disabled}
          onAdd={() => addText()}
          onSelect={(id, start) => {
            selectClip(id)
            seek(start)
          }}
        />
      )
      break
    case 'color':
      sidebar = (
        <ClipColorControls
          standalone
          key={colors.selected?.id ?? 'color-library'}
          disabled={colors.disabled}
          value={colors.selected?.colorAdjustment}
          onAddPreset={colors.add}
          onPreview={(color) => colors.preview(color)}
          onPreviewPreset={(color) => colors.preview(color, true)}
          onChange={colors.change}
          editingLayer={!!colors.selected}
        />
      )
      break
    case 'properties':
      if (transitions.active) {
        sidebar = (
          <TransitionProperties
            key={transitions.active.right.id}
            seam={transitions.active}
            editing={transitions}
          />
        )
        break
      }
      sidebar = propertyClip ? (
        properties(closeSidebar)
      ) : (
        <ProjectSettings doc={doc} disabled={disabled} onCommit={session.commit} />
      )
      break
  }
  if (batchText && workspaceTool === (isSubtitle(batchText[0]) ? 'subtitles' : 'text')) {
    sidebar = (
      <BatchTextPanel
        key={JSON.stringify(session.selectedIds)}
        selected={batchText}
        disabled={disabled}
        projectWidth={projectWidth}
        projectHeight={projectHeight}
        onChange={(next, field, preset) =>
          session.commit(updateSelectedText(doc, batchText, next, field, preset))
        }
      />
    )
  }
  return (
    <TooltipProvider>
      <TextPreviewContext.Provider value={previewText}>
        <ClipActionsContext.Provider value={session}>
          {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The editor region delegates shortcuts and clip actions from its controls. */}
          <div
            ref={panelRef}
            role="region"
            tabIndex={-1}
            data-window-preview={fullscreenMode === 'window' || undefined}
            aria-label={t('videoEditor.editorTitle')}
            aria-describedby={descriptionId}
            className={cn(
              'video-editor relative isolate flex h-full min-h-0 w-full flex-col gap-0 overflow-hidden bg-background text-sm text-foreground',
              className,
            )}
            onDoubleClick={(e) => {
              if (disabled || !(e.target instanceof Element)) return
              const id = e.target.closest<HTMLElement>('[data-edit-clip]')?.dataset.editClip
              if (!id || clip?.kind !== 'text' || clip.id !== id || clipHidden(doc, clip)) return
              revealText(clip)
              setEditingText(id)
            }}
            onFocusCapture={(e) => {
              if (!e.target.closest('.edit-text-style')) return
              const target =
                batchText?.find((c) => time >= c.start && time < c.start + c.duration) ??
                batchText?.[0] ??
                clip
              if (target?.kind === 'text') revealText(target)
            }}
            onPointerDownCapture={(e) => {
              const input = e.currentTarget.ownerDocument.activeElement
              if (
                input instanceof HTMLTextAreaElement &&
                input !== e.target &&
                e.currentTarget.contains(input)
              )
                input.blur()
            }}
            onWheel={(e) => e.stopPropagation()}
            onDragOverCapture={(event) => {
              colors.drop(event, zoom)
              dropTextPreset(event, zoom, addText)
            }}
            onDropCapture={(event) => {
              colors.drop(event, zoom)
              dropTextPreset(event, zoom, addText)
            }}
            data-color-selected={colors.selected?.id}
            data-transition-selected={
              transitions.selected.length > 0 || transitions.playbackEnd !== undefined || undefined
            }
            onKeyDown={(event) => {
              const input = (event.target as HTMLElement).closest(
                'input,textarea,[contenteditable=true]',
              )
              if (!input && colors.keyDown(event)) return
              if (
                !input &&
                transitions.selected.length &&
                ((event.key.toLowerCase() === 's' && !event.ctrlKey && !event.metaKey) ||
                  (event.key.toLowerCase() === 'b' && (event.ctrlKey || event.metaKey)))
              ) {
                event.preventDefault()
                event.stopPropagation()
                return
              }
              if (
                !input &&
                (transitions.selected.length || transitions.playbackEnd !== undefined) &&
                (event.key === 'Delete' || event.key === 'Backspace' || event.key === 'Escape')
              ) {
                event.preventDefault()
                event.stopPropagation()
                if (event.key === 'Escape' || transitions.playbackEnd !== undefined)
                  transitions.clear()
                else if (!disabled) transitions.remove()
                return
              }
              if (
                !input &&
                (event.ctrlKey || event.metaKey) &&
                ['=', '+', '-'].includes(event.key)
              ) {
                event.preventDefault()
                event.stopPropagation()
                setZoom((z) =>
                  Math.max(
                    timelineScale(timelineWidth, 0),
                    Math.min(
                      timelineScale(timelineWidth, 100),
                      z * (event.key === '-' ? 0.8 : 1.25),
                    ),
                  ),
                )
                return
              }
              if (!input && (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'a') {
                transitions.clear()
                colors.clear()
              }
              handleVideoEditorKeyDown(event, session)
            }}
          >
            <header
              inert={blocking}
              data-video-editor-controls
              className="flex min-h-12 shrink-0 items-center justify-between gap-2 px-3 pt-[env(safe-area-inset-top)]"
            >
              <h2 className="min-w-0 flex-1 truncate text-[0.8125rem]/5 font-medium">
                {title || t('videoEditor.editorTitle')}
              </h2>
              {mediaStatus}
              <div className="ml-auto flex items-center gap-1">
                <VideoEditorFeedback
                  session={session}
                  onRetryPreview={() => setPreviewRevision((n) => n + 1)}
                />
                <EditExportMenu
                  doc={doc}
                  title={title}
                  stageRef={stageRef}
                  onOpen={() => {
                    transitions.cancel()
                    session.stop()
                  }}
                  projectResolution={doc.resolution}
                  frameRate={doc.frameRate}
                  recommendedResolution={recommendedResolution}
                  loading={exporting || busy === 'export'}
                  actions={exportActions}
                  projectExport={projectExport}
                  disabled={disabled || !duration || session.missing || !session.canExport}
                  onExport={startExport}
                />
                {(onClose || busy === 'export') && (
                  <EditIconButton
                    label={busy === 'export' ? 'cancelExport' : 'close'}
                    className="[&_svg]:size-3.5"
                    icon={X}
                    disabled={blocking}
                    onClick={() => {
                      if (busy === 'export') session.cancel()
                      else onClose?.()
                    }}
                  />
                )}
              </div>
            </header>
            <div className="contents" inert={Boolean(busy)}>
              <p id={descriptionId} className="sr-only">
                {t('videoEditor.description')}
              </p>
              {mediaPanel ? (
                <EditWorkspace
                  active={activeSidebar}
                  onToggleSidebar={() => {
                    if (activeSidebar) {
                      setCollapsedTool(activeSidebar)
                      return
                    }
                    setToolOverride(collapsedTool)
                    setCollapsedTool(undefined)
                  }}
                  onSelect={(tool) => {
                    transitions.clear()
                    onDismissMediaPreview?.()
                    if (tool !== 'color') colors.clear()
                    else colors.cancel()
                    setCollapsedTool(undefined)
                    setToolOverride(activeSidebar === tool ? 'closed' : tool)
                  }}
                  sidebar={sidebar}
                  preview={preview}
                  hasMusic={Boolean(musicPanel)}
                  mediaPreview={
                    workspaceTool === 'media' || workspaceTool === 'music' ? mediaPreview : null
                  }
                  canColor={duration > 0}
                  previewControls={
                    duration > 0 && (
                      <>
                        {volumeControl}
                        <EditIconButton
                          label="fullscreen"
                          icon={Scan}
                          onClick={() => void fullscreen()}
                        />
                      </>
                    )
                  }
                />
              ) : (
                <div className="edit-workspace relative flex min-h-0 flex-1 flex-col gap-1 pb-1 md:flex-row md:gap-3 md:pb-2">
                  {preview}
                  {(propertyClip || showSubtitles) && (
                    <aside
                      data-video-editor-controls
                      className="mx-1 min-h-0 basis-1/2 overflow-hidden rounded-content bg-surface-raised md:mx-0 md:w-72 md:shrink-0 md:basis-auto xl:w-[clamp(18rem,20vw,26rem)]"
                    >
                      {showSubtitles ? (
                        <SubtitlePanel
                          session={session}
                          onClose={() => {
                            setSubtitlesOpen(false)
                            session.setSelected(null)
                          }}
                        />
                      ) : (
                        properties(() => session.setSelected(null))
                      )}
                    </aside>
                  )}
                </div>
              )}
              <div
                className="edit-timeline-panel relative mx-1 mb-1 flex min-h-44 shrink-0 flex-col rounded-b-content border border-border bg-surface"
                style={{
                  flexBasis: timelineHeight ?? 'calc(40% - 20px)',
                  maxHeight: 'calc(50% - 24px)',
                }}
              >
                <div
                  role="separator"
                  aria-label={t('videoEditor.resizeTimeline')}
                  aria-orientation="horizontal"
                  aria-valuenow={timelineHeight}
                  tabIndex={0}
                  className="absolute inset-x-0 -top-1 z-10 h-2 cursor-ns-resize touch-none outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  onDoubleClick={() => setTimelineHeight(undefined)}
                  onKeyDown={(e) => {
                    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return
                    e.preventDefault()
                    resizeTimeline(
                      e.currentTarget.parentElement!.clientHeight +
                        (e.key === 'ArrowUp' ? -12 : 12),
                    )
                  }}
                  onPointerDown={(e) => {
                    if (e.button !== 0) return
                    timelineDrag.current = {
                      y: e.clientY,
                      height: e.currentTarget.parentElement!.clientHeight,
                    }
                    e.currentTarget.setPointerCapture(e.pointerId)
                  }}
                  onPointerMove={(e) => {
                    const start = timelineDrag.current
                    if (start && e.currentTarget.hasPointerCapture(e.pointerId))
                      resizeTimeline(start.height + start.y - e.clientY)
                  }}
                  onLostPointerCapture={() => {
                    timelineDrag.current = undefined
                  }}
                />
                <EditTransport
                  timelinePreview={timelinePreview}
                  colors={colors}
                  transitionSelected={transitions.selected.length > 0}
                  timelineWidth={timelineWidth}
                  session={session}
                  zoom={zoom}
                  snapping={snapping}
                  previewMuted={silentPreview}
                  expandedWorkspace={Boolean(mediaPanel)}
                  togglePlay={togglePlay}
                  onAddText={() => addText()}
                  subtitlesOpen={showSubtitles}
                  onSubtitles={() => addSubtitleTrack()}
                  onZoom={setZoom}
                  onSnap={() => setSnapping((s) => !s)}
                  onTogglePreviewMute={togglePreviewMute}
                  onBack={mediaPanel ? onClose : undefined}
                  onFullscreen={() => void fullscreen()}
                />

                <EditTimeline
                  onViewport={setTimelineWidth}
                  onSkim={setSkimTime}
                  onScrub={scrubPreview}
                  colors={colors}
                  transitions={mediaPanel ? transitions : undefined}
                  onReplaceTransition={() => setToolOverride('transitions')}
                  doc={doc}
                  selected={selected}
                  time={time}
                  disabled={disabled}
                  playing={playing}
                  playbackFrameRef={playbackFrameRef}
                  zoom={zoom}
                  snapping={snapping}
                  onZoom={setZoom}
                  onSelect={(id) => {
                    setSubtitlesOpen(doc.clips.some((item) => item.id === id && isSubtitle(item)))
                    if (id) selectClip(id)
                    else {
                      transitions.clear()
                      colors.clear()
                      session.setSelected(null)
                      setToolOverride('properties')
                    }
                  }}
                  onSeek={seek}
                  onCommit={session.commit}
                />
              </div>
            </div>
            {blocking && (
              <EditBusyOverlay
                label={busy === 'separateAudio' ? 'separatingAudio' : 'loading'}
                onCancel={session.cancel}
              />
            )}
          </div>
        </ClipActionsContext.Provider>
      </TextPreviewContext.Provider>
    </TooltipProvider>
  )
}
