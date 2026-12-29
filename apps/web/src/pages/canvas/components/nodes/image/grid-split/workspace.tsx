import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useContext, useEffect, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import {
  useReactFlow,
  NodeToolbar,
  Position,
  ViewportPortal,
  useStore as useFlowStore,
} from '@xyflow/react'
import { useShallow } from 'zustand/react/shallow'
import { useStore } from 'zustand'
import { Check, X, Group } from 'lucide-react'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useGridSplitController } from '@/pages/canvas/hooks/use-grid-split-controller'
import { createGridSplitOperation } from '@/pages/canvas/editor/image/grid-split/operation'
import { exportGridImages } from '@/pages/canvas/editor/image/grid-split/export-images'
import { uploadCroppedImage } from '@/services/api/image-assets'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { GridMenu } from '@/pages/canvas/components/groups/grid/grid-menu'
import { GridLines } from './grid-lines'
import { cn } from '@opengencanvas/ui/lib/utils'

export default function GridSplitWorkspace({
  nodeId,
  onClose,
  options,
  onBusyChange,
}: ToolWorkspaceProps) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId)?.data.result)
  const [operation] = useState(() => {
    if (!source || !persistence) throw new Error('图片或保存服务不可用')
    return createGridSplitOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: source.id, hydration: editor.read().hydration },
      uploadCroppedImage,
    )
  })
  const { configured, stage, xs, ys, setXs, setYs, selected, cells, configure, toggle } =
    useGridSplitController(options?.grid)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [progress, setProgress] = useState('')
  const mounted = useRef(true),
    pending = useRef(false),
    abort = useRef<AbortController | null>(null)
  const writable = useStore(editor.session, (s) => s.writable)
  const current = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === nodeId)?.data.result?.id,
  )
  const invalid = !writable || current !== source?.id
  useEffect(() => {
    mounted.current = true
    operation.activate()
    return () => {
      mounted.current = false
      operation.dispose()
      abort.current?.abort()
    }
  }, [operation])
  useBlocker({
    shouldBlockFn: async () =>
      pending.current ? !(await confirmAction('切图尚未完成，仍要离开画布？')) : false,
    enableBeforeUnload: () => pending.current,
  })
  const frame = useFlowStore(
    useShallow((state) => {
      const node = state.nodeLookup.get(nodeId)
      return node
        ? {
            x: node.internals.positionAbsolute.x,
            y: node.internals.positionAbsolute.y,
            width: node.measured.width ?? node.width ?? 480,
            height: node.measured.height ?? node.height ?? 270,
          }
        : null
    }),
  )
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending.current && !event.defaultPrevented) onClose()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [onClose])
  const locked = busy || operation.frozen || invalid
  const confirm = async () => {
    if (pending.current || !configured || !selected.size || invalid) return
    pending.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    abort.current = new AbortController()
    try {
      const id = await operation.run(
        ys.length - 1,
        xs.length - 1,
        () => exportGridImages(source!.url, xs, ys, selected, abort.current!.signal),
        (done, total) => {
          if (mounted.current) setProgress(`${done}/${total}`)
        },
      )
      if (mounted.current && id) {
        onBusyChange?.(false)
        onClose()
        void flow.fitView({ nodes: [{ id }], padding: 0.3, maxZoom: 1, duration: 0 })
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '切图失败，请重试')
    } finally {
      pending.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  return (
    <>
      <NodeToolbar
        nodeId={nodeId}
        isVisible
        position={Position.Top}
        offset={34}
        style={{ zIndex: 1100 }}
      >
        <section
          aria-label="宫格切图"
          data-canvas-controls
          className="nodrag nopan flex max-w-[calc(100vw-24px)] flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-0.5 text-sm text-foreground shadow-panel"
        >
          <IconButton
            className="size-8"
            aria-label="关闭宫格切图"
            disabled={busy}
            onClick={onClose}
          >
            <X />
          </IconButton>
          <span className="h-6 w-px bg-contrast/10" />
          <GridMenu
            label={configured ? `${ys.length - 1} × ${xs.length - 1}` : '选择宫格'}
            iconOnly={configured}
            defaultOpen={!configured}
            disabled={locked}
            onSelect={configure}
          />
          {configured && (
            <>
              <span className="h-6 w-px bg-contrast/10" />
              <span aria-live="polite">
                {selected.size ? `已选 ${selected.size} 个宫格` : '请选择宫格进行操作'}
              </span>
              <Button
                variant="ghost"
                className="h-8 gap-1.5 rounded-lg px-2 text-sm"
                type="button"
                disabled={busy || invalid || !selected.size}
                onClick={() => void confirm()}
              >
                {!busy && <Group className="size-3.5" />}
                {busy && <Spinner aria-hidden />}
                {busy ? `上传 ${progress}` : operation.inserted ? '重试保存' : '创建分镜组'}
              </Button>
            </>
          )}
          {(error || invalid) && (
            <FormError>
              {error || (invalid ? '原图或编辑资格已改变，请重新打开工具' : '')}
            </FormError>
          )}
        </section>
      </NodeToolbar>
      {configured && frame && (
        <ViewportPortal>
          <div
            ref={stage}
            data-canvas-controls
            role="group"
            aria-label="选择宫格切片"
            className="nodrag nopan pointer-events-auto absolute z-[1001] overflow-hidden rounded-xl text-sm"
            style={{ left: frame.x, top: frame.y, width: frame.width, height: frame.height }}
          >
            <img
              src={source?.url}
              alt="待切图原图"
              className="pointer-events-none size-full object-fill"
              draggable={false}
            />
            {cells.map((cell) => (
              <Button
                key={cell.id}
                variant="ghost"
                aria-label={`切片 ${cell.id}`}
                aria-pressed={selected.has(cell.id)}
                disabled={locked}
                className={cn(
                  'absolute min-h-0 rounded-none border p-0',
                  selected.has(cell.id)
                    ? 'border-contrast/80 bg-contrast/20 hover:bg-contrast/25'
                    : 'border-transparent bg-transparent hover:bg-contrast/5',
                )}
                style={{
                  left: `${xs[cell.column] * 100}%`,
                  top: `${ys[cell.row] * 100}%`,
                  width: `${(xs[cell.column + 1] - xs[cell.column]) * 100}%`,
                  height: `${(ys[cell.row + 1] - ys[cell.row]) * 100}%`,
                }}
                onClick={(event) => toggle(cell.id, event.shiftKey)}
              >
                {selected.has(cell.id) && (
                  <span className="flex items-center gap-1 rounded bg-contrast/85 px-2 py-1 text-sm text-primary-foreground">
                    <Check className="size-3.5" />
                    {cell.id}
                  </span>
                )}
              </Button>
            ))}
            <GridLines
              axis="x"
              boundaries={xs}
              onChange={setXs}
              stageRef={stage}
              disabled={locked}
            />
            <GridLines
              axis="y"
              boundaries={ys}
              onChange={setYs}
              stageRef={stage}
              disabled={locked}
            />
          </div>
        </ViewportPortal>
      )}
    </>
  )
}
