import { lazy, Suspense, useContext, useEffect, useMemo, useRef, useState } from 'react'
import { useInfiniteQuery } from '@tanstack/react-query'
import { ChevronDown, Loader2, RotateCcw } from 'lucide-react'
import { useStore } from 'zustand'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { canvasMessages } from '@/i18n/messages/canvas'
import {
  PersistenceContext,
  useCanvasEditor,
  useCanvasNodeWritable,
} from '@/pages/canvas/components/context'
import { isActiveTask } from '@/pages/canvas/editor/image/generation'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { listNodeGenerationHistory } from '@/pages/canvas/services/canvases'
import type { CanvasNodeGenerationBatch } from '@/types/canvas'
import type { MediaKind } from '@/types/media'

const NodeHistoryDialog = lazy(() => import('./node-history-dialog'))
const t = canvasMessages.nodeHistory

export function NodeHistoryButton({
  nodeId,
  name,
  kind,
}: {
  nodeId: string
  name: string
  kind: MediaKind
}) {
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const focused = useStore(editor.session, (state) => state.selectedId === nodeId)
  const canEdit = useStore(editor.session, (state) => state.canEdit && state.writable)
  const scopeId = useStore(editor.session, (state) => state.scopeId)
  const taskId = useStore(editor.images.state, (state) => state.nodeTasks[nodeId])
  const canvasId = persistence?.controller.canvasId
  if (!canvasId || !scopeId || !focused || !canEdit || !taskId) return null
  return (
    <HistoryButton
      key={`${scopeId}:${canvasId}:${nodeId}`}
      {...{ nodeId, name, kind, scopeId, canvasId, taskId }}
    />
  )
}

function HistoryButton({
  nodeId,
  name,
  kind,
  scopeId,
  canvasId,
  taskId,
}: {
  nodeId: string
  name: string
  kind: MediaKind
  scopeId: string
  canvasId: string
  taskId: string
}) {
  const editor = useCanvasEditor()
  const { controller, status } = useContext(PersistenceContext)!
  const notifications = useNotifications()
  const writable = useCanvasNodeWritable(nodeId)
  const task = useImageNodeTask(editor, nodeId)
  const assetId = useStore(
    editor.document,
    (state) => state.nodes.find((node) => node.id === nodeId)?.data.result?.id,
  )
  const [open, setOpen] = useState(false)
  const [applying, setApplying] = useState(false)
  const [applyError, setApplyError] = useState('')
  const lock = useRef(false)
  const buttonRef = useRef<HTMLButtonElement>(null)
  const key = useMemo(
    () => ['canvas-node-generation-history', editor.images.tasksKey[1], scopeId, canvasId, nodeId],
    [editor, scopeId, canvasId, nodeId],
  )
  const query = useInfiniteQuery(
    {
      queryKey: key,
      queryFn: ({ pageParam, signal }) =>
        listNodeGenerationHistory(canvasId, nodeId, scopeId, pageParam, signal),
      initialPageParam: '',
      getNextPageParam: (page) => page.nextCursor,
      retry: false,
    },
    editor.queryClient,
  )
  const saved = status.mode === 'saved'
  const refresh = `${taskId}:${task?.status ?? ''}:${saved ? (assetId ?? '') : ''}`
  const previous = useRef(refresh)
  useEffect(() => {
    if (previous.current === refresh) return
    previous.current = refresh
    void editor.queryClient.invalidateQueries({ queryKey: key })
  }, [editor, key, refresh])

  const page = query.data?.pages[0]
  const versions = useMemo(() => {
    const batches = new Map<string, CanvasNodeGenerationBatch>()
    const first = query.data?.pages[0]?.currentBatch
    if (first) batches.set(first.taskId, first)
    for (const result of query.data?.pages ?? [])
      for (const item of result.batches) batches.set(item.taskId, item)
    return [...batches.values()].sort(
      (a, b) => b.createdAt.localeCompare(a.createdAt) || b.taskId.localeCompare(a.taskId),
    )
  }, [query.data])
  const blocked = isActiveTask(task)
  async function apply(version: CanvasNodeGenerationBatch, selectedAssetId: string) {
    if (lock.current || !writable || blocked) return
    lock.current = true
    setApplying(true)
    setApplyError('')
    try {
      await controller.beforeOperation()
      if (!editor.commands.selectGenerationHistory(nodeId, taskId, version, selectedAssetId)) {
        setApplyError(t.changed)
        return
      }
      await controller.flush()
      if (
        controller.dirty ||
        editor.read().nodes.find((node) => node.id === nodeId)?.data.result?.id !== selectedAssetId
      )
        throw new Error(t.applyFailed)
      notifications.info(t.applied)
      if (version.nodePrompt === undefined) notifications.info(t.missingPrompt)
      await editor.queryClient.invalidateQueries({ queryKey: key })
    } catch {
      setApplyError(t.applyFailed)
    } finally {
      lock.current = false
      setApplying(false)
    }
  }

  if (!open && !query.isError && page && page.totalBatches < 2) return null
  const label = query.isError ? t.loadError : page ? t.open(page.totalAssets) : t.loading
  return (
    <div
      className="nodrag nopan absolute top-3 right-3 z-40 min-h-8 min-w-8"
      data-canvas-controls
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      <Button
        ref={buttonRef}
        size="sm"
        variant="outline"
        aria-label={label}
        title={label}
        aria-haspopup="dialog"
        aria-expanded={open}
        className="min-w-12 rounded-control border-border-strong bg-surface/90 text-foreground shadow-panel backdrop-blur hover:bg-surface-hover"
        onClick={(event) => {
          event.stopPropagation()
          setApplyError('')
          setOpen(true)
        }}
      >
        {query.isError ? (
          <RotateCcw className="size-3.5" aria-hidden />
        ) : page ? (
          <>
            <span className="tabular-nums">{new Intl.NumberFormat().format(page.totalAssets)}</span>
            <ChevronDown className="size-3.5" aria-hidden />
          </>
        ) : (
          <Loader2 className="size-3.5 animate-spin motion-reduce:animate-none" aria-hidden />
        )}
      </Button>
      {open && (
        <Suspense fallback={null}>
          <NodeHistoryDialog
            name={name}
            kind={kind}
            versions={versions}
            totals={page}
            currentId={saved ? assetId : page?.currentAssetId}
            loading={query.isFetching}
            error={query.isError}
            applying={applying}
            applyError={applyError}
            canApply={writable && !blocked}
            hasMore={query.hasNextPage}
            onApply={apply}
            onMore={() => void query.fetchNextPage()}
            onRetry={() => void query.refetch()}
            onClose={() => setOpen(false)}
            onRestoreFocus={() => buttonRef.current?.focus()}
          />
        </Suspense>
      )}
    </div>
  )
}
