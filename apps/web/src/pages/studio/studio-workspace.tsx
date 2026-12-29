import { studioMessages } from '@/i18n/messages/studio'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useNavigate } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import {
  ArrowLeft,
  Box,
  Camera,
  Clock3,
  Check,
  Code2,
  Download,
  Ellipsis,
  Grid2X2,
  Focus,
  Image,
  Lightbulb,
  Menu,
  MessageSquare,
  Move,
  Pencil,
  Plus,
  Redo2,
  Rotate3D,
  Save,
  Scaling,
  Spline,
  Settings2,
  Undo2,
  Upload,
  Video,
  X,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FloatingAgentPanel, FloatingAgentHeader } from '@/components/agent/floating-agent-panel'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useStudioProject } from '@/pages/studio/hooks/use-studio-project'
import { useStudioAgent } from '@/pages/studio/hooks/use-studio-agent'
import { StudioViewport } from '@/pages/studio/components/viewport/viewport'
import { StudioSceneTree } from '@/pages/studio/components/inspector/scene-tree'
import { StudioInspector } from '@/pages/studio/components/inspector/inspector'
import { StudioPathDrawing } from '@/pages/studio/components/viewport/path-drawing'
import { StudioTimeline } from '@/pages/studio/components/viewport/timeline'
import { StudioChat } from '@/pages/studio/components/conversation/chat'
import { StudioAnnotation } from '@/pages/studio/components/viewport/annotation'
import { StudioDialog } from '@/pages/studio/components/dialog'
import { StudioResultPreview } from '@/pages/studio/components/conversation/result-preview'
import {
  buildStudioScene,
  studioCapabilities,
  uploadStudioAsset,
} from '@/pages/studio/services/studios'
import { removeStudioDraft } from '@/services/studio-drafts'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { demoStudioSource, studioActor } from '@/pages/studio/scene/document'
import type { StudioRuntime } from '@/pages/studio/rendering/runtime'
import type { StudioAsset, StudioEntity } from '@/types/studio'
import type { AgentRunDetail } from '@opengencanvas/client/types/agent'
import { cn } from '@opengencanvas/ui/lib/utils'

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob),
    link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 30000)
}

export function StudioWorkspace({ projectId, userId }: { projectId: string; userId: string }) {
  const confirmAction = useAppConfirmation()
  const { session, persistence, drafts, setDrafts } = useStudioProject(projectId, userId),
    runtime = useRef<StudioRuntime | null>(null),
    agent = useStudioAgent(session, persistence, userId, runtime),
    navigate = useNavigate()
  const state = useStore(
      session.store,
      useShallow(({ time: _time, ...view }) => view),
    ),
    fileInput = useRef<HTMLInputElement>(null),
    abortExport = useRef<AbortController | null>(null)
  const capabilities = useQuery({
    queryKey: ['studio-capabilities'],
    queryFn: studioCapabilities,
    retry: false,
  })
  const [drawingPath, setDrawingPath] = useState(false)
  const [drawingActor, setDrawingActor] = useState<string | null>(null)
  const [sceneMenuOpen, setSceneMenuOpen] = useState(false)
  const [timelineVisible, setTimelineVisible] = useState(true)
  const chatTrigger = useRef<HTMLButtonElement>(null)
  const [chatExpanded, setChatExpanded] = useState(false),
    [left, setLeft] = useState(false),
    [right, setRight] = useState(false),
    [dialog, setDialog] = useState<'add' | 'export' | 'source' | null>(null)
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false),
    [source, setSource] = useState(''),
    [progress, setProgress] = useState(0),
    [annotation, setAnnotation] = useState<Blob | null>(null),
    [attachments, setAttachments] = useState<StudioAsset[]>([]),
    [preview, setPreview] = useState<AgentRunDetail | null>(null)
  const [leaveError, setLeaveError] = useState('')
  const report = useCallback((message: string) => setError(message), [])
  const focusSelection = useCallback(() => {
    if (session.store.getState().editing || session.store.getState().exporting) return
    session.store.setState({ cameraId: null, playing: false })
    runtime.current?.frameSelection()
  }, [session])
  useEffect(() => () => abortExport.current?.abort(), [])
  useEffect(() => {
    const keydown = (event: KeyboardEvent) => {
      if (
        (event.target as HTMLElement).closest(
          'input,textarea,select,[contenteditable=true],[role=dialog],[role=alertdialog]',
        ) ||
        dialog ||
        annotation ||
        preview
      )
        return
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's') {
        event.preventDefault()
        void persistence
          .flush()
          .catch((e: unknown) => report(e instanceof Error ? e.message : studioMessages.saveFailed))
        return
      }
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
        event.preventDefault()
        session.history(event.shiftKey ? 'redo' : 'undo')
        return
      }
      if (event.key === 'Delete' || event.key === 'Backspace') {
        if (state.selectedId) {
          event.preventDefault()
          session.remove(state.selectedId)
        }
      }
      if (event.key.toLowerCase() === 'w') session.store.setState({ transformMode: 'translate' })
      if (event.key.toLowerCase() === 'e') session.store.setState({ transformMode: 'rotate' })
      if (event.key.toLowerCase() === 'r') session.store.setState({ transformMode: 'scale' })
      if (event.key.toLowerCase() === 'f') focusSelection()
    }
    window.addEventListener('keydown', keydown)
    return () => window.removeEventListener('keydown', keydown)
  }, [session, persistence, state.selectedId, dialog, annotation, preview, report, focusSelection])
  async function importFile(file?: File) {
    if (!file || busy) return
    setBusy(true)
    setError('')
    try {
      const asset = await uploadStudioAsset(projectId, file, crypto.randomUUID())
      session.addAsset(asset)
      if (asset.contentType === 'model/gltf-binary') {
        const metadata = asset.metadata as { duration?: number }
        session.add('model', asset.id, metadata.duration)
      } else {
        setAttachments((old) => [...old.slice(-3), asset])
        setChatExpanded(true)
      }
      await persistence.flush()
    } catch (e) {
      report(e instanceof Error ? e.message : studioMessages.importFailed)
    } finally {
      setBusy(false)
    }
  }
  async function exportFile(format: 'png' | 'glb' | 'mp4' | 'webm') {
    const view = runtime.current
    if (!view || busy) return
    setBusy(true)
    setError('')
    setProgress(0)
    session.store.setState({ exporting: true, playing: false })
    const abort = new AbortController()
    abortExport.current = abort
    try {
      const blob =
        format === 'png'
          ? await view.capture()
          : format === 'glb'
            ? await view.exportGLB(abort.signal)
            : await view.exportVideo(format, abort.signal, setProgress)
      download(blob, `${state.name || 'scene'}.${format}`)
      setDialog(null)
    } catch (e) {
      if (!abort.signal.aborted)
        report(e instanceof Error ? e.message : studioMessages.exportFailed)
    } finally {
      session.store.setState({ exporting: false })
      setBusy(false)
      abortExport.current = null
    }
  }
  async function build() {
    if (busy || !source.trim()) return
    setBusy(true)
    setError('')
    try {
      await persistence.flush()
      const original = session.store.getState(),
        result = await buildStudioScene(projectId, crypto.randomUUID(), original.revision, source)
      session.addAsset(result.asset)
      const current = session.store.getState()
      if (current.revision !== original.revision || current.sequence !== original.sequence)
        throw new Error(studioMessages.outdatedScene)
      session.edit((doc) => ({
        ...doc,
        baseAssetId: result.asset.id,
        source: result.source,
        duration: Math.max(0.2, result.duration),
        entities: [],
        overrides: [],
        paths: [],
        actorTracks: [],
        shots: [],
      }))
      await persistence.flush()
      setDialog(null)
    } catch (e) {
      report(e instanceof Error ? e.message : studioMessages.buildFailed)
    } finally {
      setBusy(false)
    }
  }
  async function leave() {
    setLeaveError('')
    try {
      await persistence.flush()
    } catch (cause) {
      setLeaveError(cause instanceof Error ? cause.message : studioMessages.projectSaveFailed)
      return
    }
    await navigate({ to: '/studio' })
  }
  const editingView = !state.cameraId || state.cameraId === 'top'
  const showGrid =
    state.gridVisible ?? (!state.document.baseAssetId && !state.document.entities.length)
  const disabled = !state.hydrated || busy || state.mode === 'conflict'
  return (
    <main
      className="relative flex h-dvh min-h-0 flex-col overflow-hidden bg-panel text-sm text-contrast/85"
      aria-label={studioMessages.workspace}
    >
      <header className="pointer-events-none absolute top-3 right-3 left-3 z-30 flex items-start justify-between gap-2">
        <div className="pointer-events-auto flex flex-wrap items-center gap-1">
          <div className="flex items-center gap-1 rounded-xl border border-line bg-popover/95 p-1">
            <IconButton
              aria-label={studioMessages.backToStudio}
              onClick={() => {
                void leave()
              }}
            >
              <ArrowLeft />
            </IconButton>
            <Input
              aria-label={studioMessages.projectName}
              className="h-8 w-36 border-transparent bg-transparent px-1 text-sm focus-visible:outline-none max-sm:w-24"
              value={state.name}
              maxLength={128}
              disabled={disabled}
              onChange={(event) => session.rename(event.currentTarget.value)}
            />
            <IconButton
              aria-label={studioMessages.sceneObjects}
              aria-pressed={left}
              onClick={() => setLeft(!left)}
            >
              <Menu />
            </IconButton>
          </div>
          <div className="flex items-center gap-1 rounded-xl bg-popover/95 p-1 max-sm:hidden">
            <IconButton
              aria-label={studioMessages.timeline}
              aria-pressed={timelineVisible}
              className={cn(
                timelineVisible && 'bg-contrast/90 text-primary-foreground hover:bg-primary',
              )}
              onClick={() => setTimelineVisible(!timelineVisible)}
            >
              <Clock3 />
            </IconButton>
            <IconButton
              aria-label={studioMessages.screenshot}
              disabled={disabled || !state.tree.length}
              onClick={() => {
                void exportFile('png')
              }}
            >
              <Camera />
            </IconButton>
            <IconButton
              aria-label={
                state.mode === 'saving'
                  ? studioMessages.saving
                  : state.mode === 'saved'
                    ? studioMessages.saved
                    : studioMessages.save
              }
              disabled={!state.hydrated || state.mode === 'saving' || state.mode === 'conflict'}
              onClick={() => {
                void persistence
                  .flush()
                  .catch((e: unknown) =>
                    report(e instanceof Error ? e.message : studioMessages.saveFailed),
                  )
              }}
            >
              {state.mode === 'saving' || state.mode === 'loading' ? (
                <Spinner aria-hidden />
              ) : state.mode === 'saved' ? (
                <Check className="text-contrast/40 light:text-muted-foreground" />
              ) : (
                <Save />
              )}
            </IconButton>
            <IconButton
              aria-label={studioMessages.undo}
              disabled={!state.undo.length || disabled}
              onClick={() => session.history('undo')}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              aria-label={studioMessages.redo}
              disabled={!state.redo.length || disabled}
              onClick={() => session.history('redo')}
            >
              <Redo2 />
            </IconButton>
          </div>
          <span className="text-contrast/55 light:text-muted-foreground" role="status">
            {state.mode === 'error'
              ? studioMessages.saveFailed
              : state.mode === 'conflict'
                ? studioMessages.versionConflict
                : state.mode === 'saving'
                  ? studioMessages.saving
                  : state.mode === 'dirty'
                    ? studioMessages.unsaved
                    : ''}
          </span>
        </div>
        <div
          role="group"
          aria-label={studioMessages.workingMode}
          className="pointer-events-auto absolute top-0 left-1/2 flex w-max -translate-x-1/2 items-center gap-1 rounded-xl border border-line bg-popover/95 p-1.5 whitespace-nowrap max-xl:top-14"
        >
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={!state.cameraId || state.cameraId === 'top'}
            className={cn(
              'gap-2 rounded-lg px-4',
              (!state.cameraId || state.cameraId === 'top') &&
                'bg-contrast/90 text-primary-foreground hover:bg-primary',
            )}
            onClick={() => session.store.setState({ cameraId: null })}
          >
            <Move className="size-3.5" />
            {studioMessages.sceneStaging}
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-pressed={!!state.cameraId && state.cameraId !== 'top'}
            className={cn(
              'gap-2 rounded-lg px-4',
              !!state.cameraId &&
                state.cameraId !== 'top' &&
                'bg-contrast/90 text-primary-foreground hover:bg-primary',
            )}
            onClick={() => session.store.setState({ cameraId: 'timeline' })}
          >
            <Video className="size-3.5" />
            {studioMessages.preview}
          </Button>
        </div>
        <div className="pointer-events-auto flex items-center gap-1 rounded-xl border border-line bg-popover/95 p-1">
          <Popover.Root open={sceneMenuOpen} onOpenChange={setSceneMenuOpen}>
            <Popover.Trigger asChild>
              <IconButton aria-label={studioMessages.moreSceneActions}>
                <Ellipsis />
              </IconButton>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                side="bottom"
                align="end"
                sideOffset={8}
                aria-label={studioMessages.sceneActions}
                className="z-50 flex w-44 flex-col gap-1 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm shadow-panel"
              >
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start gap-2"
                  disabled={disabled}
                  onClick={() => {
                    setSceneMenuOpen(false)
                    fileInput.current?.click()
                  }}
                >
                  <Upload className="size-3.5" />
                  {studioMessages.import}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start gap-2"
                  disabled={disabled}
                  onClick={() => {
                    setSceneMenuOpen(false)
                    setSource(state.document.source || demoStudioSource)
                    setDialog('source')
                  }}
                >
                  <Code2 className="size-3.5" />
                  {studioMessages.sceneCode}
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="justify-start gap-2"
                  aria-pressed={showGrid}
                  onClick={() => session.store.setState({ gridVisible: !showGrid })}
                >
                  <Grid2X2 className="size-3.5" />
                  {studioMessages.grid}
                  {showGrid && <Check className="ml-auto size-3.5" />}
                </Button>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
          <IconButton
            aria-label={studioMessages.properties}
            aria-pressed={right}
            className={cn(right && 'bg-contrast/8')}
            onClick={() => {
              setRight(!right)
              setChatExpanded(false)
            }}
          >
            <Settings2 />
          </IconButton>
          <IconButton
            ref={chatTrigger}
            aria-label={studioMessages.chat}
            aria-expanded={chatExpanded}
            aria-controls="studio-agent-panel"
            aria-pressed={chatExpanded}
            className={cn(chatExpanded && 'bg-contrast/8')}
            onClick={() => {
              setChatExpanded(!chatExpanded)
              setRight(false)
            }}
          >
            <MessageSquare />
          </IconButton>
          <Button
            size="sm"
            variant="secondary"
            className="gap-2"
            disabled={disabled || !state.tree.length}
            onClick={() => setDialog('export')}
          >
            <Download className="size-3.5" />
            <span className="max-sm:hidden">{studioMessages.export}</span>
          </Button>
        </div>
      </header>
      {(leaveError || error || state.error) && (
        <FormError>
          <span>{leaveError || error || state.error}</span>
          {leaveError && (
            <Button size="sm" variant="ghost" onClick={() => void navigate({ to: '/studio' })}>
              {studioMessages.backToList}
            </Button>
          )}
          {state.mode === 'conflict' && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() =>
                download(
                  new Blob(
                    [JSON.stringify({ name: state.name, document: state.document }, null, 2)],
                    { type: 'application/json' },
                  ),
                  'studio-draft.json',
                )
              }
            >
              {studioMessages.exportDraft}
            </Button>
          )}
          {state.mode === 'conflict' && (
            <Button size="sm" variant="ghost" onClick={() => window.location.reload()}>
              {studioMessages.reload}
            </Button>
          )}
        </FormError>
      )}
      <div className="relative flex min-h-0 flex-1">
        <aside
          aria-label={studioMessages.objectList}
          className={cn(
            'absolute top-16 bottom-3 left-3 z-20 w-56 overflow-auto rounded-xl border border-border bg-panel/95 shadow-panel max-sm:top-28',
            !left && 'hidden',
          )}
        >
          <StudioSceneTree session={session} />
        </aside>
        <div className="relative min-w-0 flex-1 overflow-hidden">
          <StudioViewport
            session={session}
            runtimeRef={runtime}
            onError={report}
            sidePanelOpen={right || chatExpanded}
          />
          {(drawingPath || drawingActor) && (
            <StudioPathDrawing
              session={session}
              runtime={() => runtime.current}
              actorId={drawingActor ?? undefined}
              onClose={() => {
                setDrawingPath(false)
                setDrawingActor(null)
              }}
            />
          )}
          <div
            className={cn(
              'absolute top-16 left-3 z-10 flex items-center gap-1 rounded-lg bg-surface-dim/95 p-1 max-xl:top-28',
              !editingView && 'hidden',
              left && 'left-[248px] max-sm:hidden',
            )}
          >
            <Button
              size="sm"
              variant="ghost"
              className={cn(!state.cameraId && 'bg-contrast/8')}
              onClick={() => session.store.setState({ cameraId: null })}
            >
              {studioMessages.orbitView}
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className={cn(state.cameraId === 'top' && 'bg-contrast/8')}
              onClick={() => session.store.setState({ cameraId: 'top' })}
            >
              {studioMessages.topView}
            </Button>
          </div>
          <div
            className={cn(
              'absolute top-28 left-3 z-10 flex max-h-[calc(100%_-_128px)] flex-col items-center gap-1 overflow-y-auto rounded-xl bg-popover/95 p-1 max-xl:top-40 max-xl:max-h-[calc(100%_-_176px)]',
              (!editingView || state.playing) && 'hidden',
              left && 'left-[248px] max-sm:left-3',
            )}
          >
            <IconButton
              aria-label={studioMessages.addObject}
              disabled={disabled}
              onClick={() => setDialog('add')}
            >
              <Plus />
            </IconButton>
            {state.selectedId && (
              <>
                <span className="my-1 h-px w-5 bg-contrast/10" />
                {(
                  [
                    [Move, 'translate', studioMessages.move],
                    [Rotate3D, 'rotate', studioMessages.rotate],
                    [Scaling, 'scale', studioMessages.scale],
                  ] as const
                ).map(([Icon, mode, label]) => (
                  <IconButton
                    key={mode}
                    aria-label={label}
                    aria-pressed={state.transformMode === mode}
                    className={cn(state.transformMode === mode && 'bg-contrast/12')}
                    disabled={disabled}
                    onClick={() => session.store.setState({ transformMode: mode, cameraId: null })}
                  >
                    <Icon />
                  </IconButton>
                ))}
                <IconButton
                  aria-label={studioMessages.drawCameraPath}
                  disabled={disabled}
                  onClick={() => {
                    session.store.setState({ cameraId: 'top', time: 0, playing: false })
                    setDrawingPath(true)
                  }}
                >
                  <Spline />
                </IconButton>
                <IconButton aria-label={studioMessages.focus} onClick={focusSelection}>
                  <Focus />
                </IconButton>
                <span className="my-1 h-px w-5 bg-contrast/10" />
                <IconButton
                  aria-label={studioMessages.annotateScene}
                  disabled={disabled || !state.tree.length}
                  onClick={() => {
                    void runtime.current
                      ?.capture()
                      .then(setAnnotation)
                      .catch((e: unknown) =>
                        report(e instanceof Error ? e.message : studioMessages.screenshotFailed),
                      )
                  }}
                >
                  <Pencil />
                </IconButton>
              </>
            )}
          </div>
          <FloatingAgentPanel
            open={chatExpanded}
            onClose={() => {
              setChatExpanded(false)
              chatTrigger.current?.focus({ preventScroll: true })
            }}
            id="studio-agent-panel"
            label="3D Agent"
          >
            <FloatingAgentHeader
              title="3D Agent"
              onClose={() => {
                setChatExpanded(false)
                chatTrigger.current?.focus({ preventScroll: true })
              }}
            />
            <StudioChat
              onExpandedChange={setChatExpanded}
              userId={userId}
              session={session}
              agent={agent}
              attachments={attachments}
              setAttachments={setAttachments}
              canGenerate={!!capabilities.data?.canBuild && !!capabilities.data?.canGenerate}
              onPreview={setPreview}
            />
          </FloatingAgentPanel>
        </div>
        <aside
          aria-label={studioMessages.objectProperties}
          className={cn(
            'absolute top-16 right-3 bottom-40 z-20 flex w-[330px] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-xl border border-border bg-field/95 shadow-panel max-sm:top-28 lg:bottom-3',
            !right && 'hidden',
          )}
        >
          <div className="flex min-h-11 items-center gap-1 border-b border-line px-3">
            <span>{studioMessages.properties}</span>
            <IconButton
              className="ml-auto"
              aria-label={studioMessages.closePanel}
              onClick={() => setRight(false)}
            >
              <X />
            </IconButton>
          </div>
          <div className="min-h-0 flex-1 overflow-auto">
            <StudioInspector
              session={session}
              runtime={() => runtime.current}
              onDrawActor={(id) => {
                session.store.setState({ cameraId: 'top', playing: false, time: 0 })
                setRight(false)
                setDrawingActor(id)
              }}
            />
          </div>
        </aside>
      </div>
      {timelineVisible && <StudioTimeline session={session} />}
      <input
        ref={fileInput}
        type="file"
        hidden
        accept=".glb,image/png,image/jpeg,image/webp"
        onChange={(event) => {
          void importFile(event.currentTarget.files?.[0])
          event.currentTarget.value = ''
        }}
      />
      <StudioDialog
        title={studioMessages.addObject}
        open={dialog === 'add'}
        onOpenChange={() => setDialog(null)}
      >
        <div className="grid grid-cols-3 gap-2 p-4">
          {(
            [
              ['box', studioMessages.cube, Box],
              ['sphere', studioMessages.sphere, Box],
              ['cylinder', studioMessages.cylinder, Box],
              ['cone', studioMessages.cone, Box],
              ['plane', studioMessages.plane, Box],
              ['torus', studioMessages.torus, Box],
              ['group', studioMessages.group, Box],
              ['actor', studioMessages.actor, Box],
              ['camera', '机位', Camera],
              ['light', '灯光', Lightbulb],
            ] as const
          ).map(([kind, label, Icon]) => (
            <Button
              key={kind}
              variant="ghost"
              className="min-h-12 gap-2"
              onClick={() => {
                if (kind === 'actor') {
                  const entities = studioActor()
                  session.edit((doc) => ({ ...doc, entities: [...doc.entities, ...entities] }))
                  session.store.setState({ selectedId: entities[0].id })
                  setRight(true)
                } else session.add(kind as StudioEntity['kind'])
                setDialog(null)
              }}
            >
              <Icon className="size-3.5" />
              {label}
            </Button>
          ))}
        </div>
      </StudioDialog>
      <StudioDialog
        title={studioMessages.sceneCode}
        open={dialog === 'source'}
        onOpenChange={() => setDialog(null)}
        locked={busy}
        className="w-[960px]"
      >
        {error && <FormError>{error}</FormError>}
        <textarea
          aria-label="Three.js 场景代码"
          spellCheck={false}
          value={source}
          maxLength={60000}
          onChange={(event) => setSource(event.currentTarget.value)}
          className="h-[60dvh] resize-none bg-panel p-4 font-mono text-sm text-contrast/80 outline-none"
          disabled={busy}
        />
        <div className="flex justify-end gap-2 p-4">
          <Button variant="ghost" onClick={() => setSource(demoStudioSource)} disabled={busy}>
            示例
          </Button>
          <Button
            disabled={busy || !capabilities.data?.canBuild || !source.trim()}
            onClick={() => {
              void build()
            }}
          >
            {busy ? '构建中' : '构建场景'}
          </Button>
        </div>
      </StudioDialog>
      <StudioDialog
        title={studioMessages.export}
        open={dialog === 'export'}
        onOpenChange={() => setDialog(null)}
        locked={busy}
      >
        <div className="grid grid-cols-2 gap-2 p-4">
          {(
            [
              [Image, 'png', 'PNG'],
              [Box, 'glb', 'GLB'],
              [Video, 'mp4', 'MP4'],
              [Video, 'webm', 'WebM'],
            ] as const
          ).map(([Icon, format, label]) => (
            <Button
              key={format}
              variant="outline"
              className="min-h-12 gap-2"
              disabled={busy}
              onClick={() => {
                void exportFile(format)
              }}
            >
              <Icon className="size-3.5" />
              {label}
            </Button>
          ))}
        </div>
        {busy && (
          <div className="flex items-center gap-3 px-4 pb-4">
            <progress
              value={progress}
              max={1}
              aria-label="导出进度"
              className="h-1 flex-1 accent-white"
            />
            <span className="text-contrast/50 tabular-nums light:text-muted-foreground">
              {Math.round(progress * 100)}%
            </span>
            <Button size="sm" variant="ghost" onClick={() => abortExport.current?.abort()}>
              取消
            </Button>
          </div>
        )}
      </StudioDialog>
      <StudioAnnotation
        projectId={projectId}
        blob={annotation}
        onClose={() => setAnnotation(null)}
        onAttach={(asset) => {
          session.addAsset(asset)
          setAttachments((old) => [...old.slice(-3), asset])
          setChatExpanded(true)
        }}
      />
      {preview && (
        <StudioResultPreview
          turn={preview}
          session={session}
          agent={agent}
          onClose={() => setPreview(null)}
        />
      )}
      <StudioDialog
        title="恢复草稿"
        open={drafts.length > 0}
        onOpenChange={() => setDrafts([])}
        locked={busy}
      >
        <div className="space-y-2 p-4">
          {drafts.map((draft) => (
            <div
              key={draft.key}
              className="flex flex-wrap items-center gap-2 rounded-lg bg-contrast/5 p-3"
            >
              <span className="mr-auto">{new Date(draft.updatedAt).toLocaleString()}</span>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() =>
                  download(
                    new Blob(
                      [JSON.stringify({ name: draft.name, document: draft.document }, null, 2)],
                      { type: 'application/json' },
                    ),
                    'studio-draft.json',
                  )
                }
              >
                {studioMessages.export}
              </Button>
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={async () => {
                  if (
                    !(await confirmAction({
                      title: '丢弃这份草稿？',
                      confirmLabel: '丢弃草稿',
                      destructive: true,
                    }))
                  )
                    return
                  setBusy(true)
                  try {
                    await removeStudioDraft(draft.key, draft)
                    setDrafts((old) => old.filter((row) => row.key !== draft.key))
                  } catch (cause) {
                    report(cause instanceof Error ? cause.message : '草稿清理失败')
                  } finally {
                    setBusy(false)
                  }
                }}
              >
                丢弃
              </Button>
              <Button
                size="sm"
                disabled={busy}
                onClick={() => {
                  setBusy(true)
                  void persistence
                    .recover(draft)
                    .then(() => setDrafts([]))
                    .catch((e: unknown) => report(e instanceof Error ? e.message : '草稿恢复失败'))
                    .finally(() => setBusy(false))
                }}
              >
                恢复
              </Button>
            </div>
          ))}
        </div>
      </StudioDialog>
    </main>
  )
}
