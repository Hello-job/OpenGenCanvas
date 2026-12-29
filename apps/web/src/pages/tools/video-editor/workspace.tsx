import { useRef, useState, type ReactNode } from 'react'
import { Trash2 } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { VideoEditorPanel } from '@/components/video-editor/components/workspace/video-editor-panel'
import { VideoEditorContext } from '@/components/video-editor/video-editor-context'
import { useVideoEditor } from '@/components/video-editor/hooks/use-video-editor'
import { EMPTY_EDIT, editDuration } from '@/components/video-editor/utils/timeline'
import type { MediaPlacement } from '@/components/video-editor/utils/media-placement'
import type {
  VideoEditDocument,
  VideoEditorSource,
  VideoEditorExportRequest,
} from '@/components/video-editor/types'
import { editorCopy as copy, videoEditorMessages as m } from '@/i18n/messages/video-editor'
import { useEditorProject } from './hooks/use-editor-project'
import { useTimelineExport } from './hooks/use-timeline-export'
import { recommendExportResolution } from './utils/export-recommendation'
import { editorContext, translate } from './services'
import { downloadEditedVideo } from './runtime/download-video'
import { clearDraft } from './runtime/drafts'
import { MediaPanel } from './components/media/media-panel'
import { SourcePreview } from './components/media/source-preview'
import { timelineMediaDrop } from './components/media/timeline-media-drop'
import {
  VIDEO_EDITOR_MEDIA_DRAG_TYPE,
  type CanvasMediaItem,
} from './components/media/video-editor-canvas-media'

type WorkspaceProps = {
  draftKey: string
  title?: string
  initial?: VideoEditDocument
  sources?: VideoEditorSource[]
  scopeId?: string
  connected?: ReadonlySet<string>
  own?: string
  readOnly?: boolean
  saving?: boolean
  missing?: boolean
  onClose?: (doc: VideoEditDocument) => void
  onConnect?: (source: CanvasMediaItem) => boolean
  onImport?: (files: File[]) => void
  uploading?: boolean
  exporting?: boolean
  onBackgroundExport?: (request: VideoEditorExportRequest) => Promise<void>
  onCanvasExport?: (blob: Blob, label: string, doc: VideoEditDocument) => Promise<void>
  projectActions?: (doc: VideoEditDocument) => ReactNode
}

export function VideoEditingWorkspace(props: WorkspaceProps) {
  const [version, setVersion] = useState(0)
  const confirm = useAppConfirmation()
  const toast = useNotifications()
  async function clear() {
    const accepted = await confirm({
      title: copy.clearTitle,
      description: copy.clearDescription,
      confirmLabel: copy.confirm,
      destructive: true,
    })
    if (!accepted) return
    try {
      await clearDraft(props.draftKey)
      setVersion((v) => v + 1)
    } catch {
      toast.error(copy.failed)
    }
  }
  return (
    <VideoEditorContext.Provider value={editorContext}>
      <Project key={JSON.stringify([props.draftKey, version])} {...props} clear={clear} />
    </VideoEditorContext.Provider>
  )
}

function Project(props: WorkspaceProps & { clear: () => Promise<void> }) {
  const state = useEditorProject(props.draftKey, props.initial ?? EMPTY_EDIT)
  if (!state.project)
    return (
      <div className="fixed inset-0 z-[141] grid place-items-center bg-background">
        <Spinner aria-label={copy.importing} />
      </div>
    )
  return <Session {...props} state={state} project={state.project} />
}

type ProjectState = ReturnType<typeof useEditorProject>
function Session({
  initial,
  project,
  state,
  scopeId,
  title = copy.title,
  sources = [],
  connected,
  own,
  readOnly,
  saving,
  missing,
  onClose,
  onConnect,
  onImport,
  uploading,
  exporting,
  onBackgroundExport,
  onCanvasExport,
  projectActions,
  clear,
}: WorkspaceProps & {
  state: ProjectState
  project: NonNullable<ProjectState['project']>
  clear: () => Promise<void>
}) {
  const input = useRef<HTMLInputElement>(null)
  const dragDepth = useRef(0)
  const dragged = useRef<CanvasMediaItem | null>(null)
  const [dragging, setDragging] = useState(false)
  const [drop, setDrop] = useState<ReturnType<typeof timelineMediaDrop>>()
  const [preview, setPreview] = useState<CanvasMediaItem>()
  const [resolution] = useState(() => recommendExportResolution(navigator))
  const media = [
    ...new Map([...project.local, ...project.library, ...sources].map((s) => [s.id, s])).values(),
  ]
  const session = useVideoEditor({
    value: project.doc,
    sources: onConnect
      ? media.filter((item) => connected?.has(item.id) || item.id.startsWith('local:'))
      : media,
    readOnly,
    translate,
    services: editorContext.services,
    autoImport: (source) =>
      !uploading &&
      (source.id.startsWith('local:') ||
        (onConnect && connected?.has(source.id)) ||
        (!initial?.clips.length &&
          !missing &&
          (connected?.has(source.id) || (!project.restored && own === source.id)))),
    onChange: (doc) => state.save({ ...project, doc }),
    onExport:
      onBackgroundExport ??
      (async ({ document, settings, signal, onProgress, destination }) => {
        const { exportEdit } = await import('./runtime/export-video')
        signal.throwIfAborted()
        const { blob } = await exportEdit(document, signal, onProgress, settings)
        signal.throwIfAborted()
        const name = settings.fileName || title
        if (destination === 'canvas' && onCanvasExport) await onCanvasExport(blob, name, document)
        else downloadEditedVideo(blob, name, settings.format)
      }),
  })
  const { doc, busy } = session
  const packing = useTimelineExport({
    doc,
    title,
    disabled: !!busy || !!uploading || session.missing,
    readOnly: !!readOnly,
  })
  const disabled = !!(busy || saving || uploading || readOnly || packing.packing)
  const added = new Set(doc.clips.flatMap((c) => (c.kind === 'text' ? [] : [c.source.url])))
  const canClear = !disabled && (state.status === 'saved' || state.status === 'failed')
  function add(source: CanvasMediaItem, target?: MediaPlacement) {
    setPreview(undefined)
    if (onConnect && !connected?.has(source.id) && !source.id.startsWith('local:')) {
      if (!onConnect(source)) return
      session.placeSource(
        source.id,
        target ??
          (source.kind === 'audio'
            ? { time: session.time }
            : { row: 'video', time: editDuration(doc) }),
      )
      return
    }
    if (!media.some((item) => item.id === source.id)) {
      state.save({ ...project, library: [...project.library, source] })
      session.placeSource(
        source.id,
        target ??
          (source.kind === 'audio'
            ? { time: session.time }
            : { row: 'video', time: editDuration(doc) }),
      )
    } else void session.addSource(source.id, false, target)
  }
  function accepts(transfer: DataTransfer) {
    return transfer.types.includes('Files') || transfer.types.includes(VIDEO_EDITOR_MEDIA_DRAG_TYPE)
  }
  function resetDrag() {
    dragged.current = null
    dragDepth.current = 0
    setDrop(undefined)
    setDragging(false)
  }
  function importFiles(files: FileList) {
    if (disabled) return
    session.stop()
    setPreview(undefined)
    if (onImport) onImport(Array.from(files))
    else state.importFiles(files)
  }
  const uploadLabel = onImport ? copy.importToCanvas : m.uploadMedia
  const status = uploading
    ? copy.uploading
    : saving
      ? copy.upload
      : busy === 'export'
        ? m.exportingButton + ' ' + Math.round(session.progress) + '%'
        : readOnly
          ? copy.readOnly
          : missing && !project.restored
            ? copy.removed
            : state.status === 'ready'
              ? null
              : copy[state.status]
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy && !saving && !uploading && !packing.packing) onClose?.(doc)
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          data-canvas-controls
          data-canvas-video-editor
          aria-describedby={undefined}
          className="nodrag nopan nowheel fixed inset-0 z-[141] h-dvh overflow-hidden bg-background text-foreground"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            if (event.currentTarget instanceof HTMLElement)
              event.currentTarget.querySelector<HTMLElement>('.video-editor')?.focus()
          }}
          onEscapeKeyDown={(event) => {
            if (preview) {
              event.preventDefault()
              setPreview(undefined)
            } else if (
              event.target instanceof Element &&
              event.target.closest(
                '[data-moving-clips], [data-transform-drag], .edit-text-style :is(input,textarea), .edit-preview-stage [role=toolbar] input, [data-edit-preview-text], [data-slider-value], [data-grade-editing], [data-transition-selected], [data-color-selected], [data-editor-search]',
              )
            )
              event.preventDefault()
          }}
          onDragEnter={(e) => {
            if (accepts(e.dataTransfer)) {
              e.stopPropagation()
              dragDepth.current++
              setDragging(true)
            }
          }}
          onDragOver={(e) => {
            if (!accepts(e.dataTransfer)) return
            e.stopPropagation()
            e.preventDefault()
            e.dataTransfer.dropEffect = disabled ? 'none' : 'copy'
            if (!disabled) setDrop(timelineMediaDrop(e, dragged.current, doc, session.time))
          }}
          onDragLeave={(e) => {
            if (!accepts(e.dataTransfer)) return
            e.stopPropagation()
            dragDepth.current = Math.max(0, dragDepth.current - 1)
            if (!dragDepth.current) {
              setDragging(false)
              setDrop(undefined)
            }
          }}
          onDrop={(e) => {
            if (!accepts(e.dataTransfer)) return
            e.stopPropagation()
            e.preventDefault()
            const source = dragged.current
            resetDrag()
            if (disabled) return
            if (source && source.id === e.dataTransfer.getData(VIDEO_EDITOR_MEDIA_DRAG_TYPE))
              add(source, timelineMediaDrop(e, source, doc, session.time)?.target)
            else importFiles(e.dataTransfer.files)
          }}
        >
          <Dialog.Title className="sr-only">{copy.title}</Dialog.Title>
          <input
            hidden
            multiple
            ref={input}
            type="file"
            accept="image/*,video/*,audio/*"
            aria-label={uploadLabel}
            onChange={(e) => {
              if (e.currentTarget.files) importFiles(e.currentTarget.files)
              e.currentTarget.value = ''
            }}
          />
          <VideoEditorPanel
            title={title}
            session={session}
            recommendedResolution={resolution}
            exporting={exporting}
            onClose={
              saving || uploading || packing.packing || !onClose ? undefined : () => onClose(doc)
            }
            projectExport={packing}
            exportActions={[
              { id: 'download', label: m.exportVideoLocal },
              ...(onCanvasExport || onBackgroundExport
                ? [{ id: 'canvas', label: m.exportVideoCanvas }]
                : []),
            ]}
            onDismissMediaPreview={() => setPreview(undefined)}
            mediaPreview={
              preview && (
                <SourcePreview
                  key={preview.id}
                  source={preview}
                  close={() => setPreview(undefined)}
                />
              )
            }
            mediaStatus={
              <>
                {status && (
                  <span
                    role="status"
                    title={copy.localOnly}
                    className="max-w-[30vw] truncate text-xs text-muted-foreground tabular-nums"
                  >
                    {status}
                  </span>
                )}
                {state.status === 'failed' && (
                  <Button size="sm" variant="ghost" onClick={() => state.save(project)}>
                    {copy.retry}
                  </Button>
                )}
                {canClear && (
                  <Button
                    size="icon"
                    variant="ghost"
                    title={copy.clear}
                    aria-label={copy.clear}
                    onClick={() => void clear()}
                  >
                    <Trash2 className="size-3.5" />
                  </Button>
                )}
                {!disabled && !session.missing && projectActions?.(doc)}
              </>
            }
            mediaPanel={
              <MediaPanel
                sources={media}
                scopeId={scopeId}
                disabled={disabled}
                added={added}
                uploadLabel={uploadLabel}
                openPicker={() => input.current?.click()}
                previewedSource={preview?.id}
                onDragSource={(s) => {
                  if (s) dragged.current = s
                  else resetDrag()
                }}
                onPreviewSource={(source) => {
                  session.stop()
                  setPreview((current) => (current?.id === source.id ? undefined : source))
                }}
                onAdd={add}
              />
            }
          />
          {drop?.preview}
          {dragging && !disabled && !drop && (
            <div className="pointer-events-none absolute inset-1 z-10 grid place-items-center rounded-navigation border-2 border-dashed border-selection">
              <span role="status" className="rounded-control bg-popover px-4 py-2 shadow-dropdown">
                {m.dropMedia}
              </span>
            </div>
          )}
          {(saving || uploading) && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-background/60">
              <Spinner aria-label={uploading ? copy.uploading : copy.upload} />
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
