import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useEffect, useRef, useState } from 'react'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import { NodeToolbar, Position } from '@xyflow/react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import {
  Camera,
  Grid2X2,
  Grid3X3,
  Hash,
  LogOut,
  Maximize2,
  Minimize2,
  RotateCcw,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  PersistenceContext,
  useCanvasEditor,
  useCanvasNodeWritable,
} from '@/pages/canvas/components/context'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { createGridSplitOperation } from '@/pages/canvas/editor/image/grid-split/operation'
import { createImageEditOperation } from '@/pages/canvas/editor/image/edit-operation'
import { uploadPanoramaView } from '@/services/api/image-assets'
import { createPanoramaRenderer, type PanoramaController } from './panorama-renderer'
import { PanoramaGuides, PanoramaDirection } from './panorama-guides'
import {
  DEFAULT_PANORAMA_VIEW,
  getPanoramaCaptureViews,
  type PanoramaCaptureKind,
} from './panorama-view'

export default function PanoramaWorkspace({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext)
  const [node] = useState(() => editor.read().nodes.find((n) => n.id === nodeId)),
    asset = node?.data.result
  const writable = useCanvasNodeWritable(nodeId)
  const frame = useInlineImageFrame(nodeId, asset ? asset.width / asset.height : 1)
  const [host, setHost] = useState<HTMLDivElement | null>(null),
    [controller, setController] = useState<PanoramaController>()
  const [ready, setReady] = useState(false),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const [pending, setPending] = useState<PanoramaCaptureKind>()
  const latestView = useRef(DEFAULT_PANORAMA_VIEW)
  const [attempt, setAttempt] = useState(0)
  const [view, setView] = useState(DEFAULT_PANORAMA_VIEW)
  const [guides, setGuides] = useState(false)
  const [overview, setOverview] = useState(false)
  const [op] = useState(() => {
    if (!asset || !save) return
    const target = { nodeId, assetId: asset.id, hydration: editor.read().hydration }
    return {
      single: createImageEditOperation(
        editor,
        save.controller,
        target,
        uploadPanoramaView,
        '全景视角',
      ),
      grid: createGridSplitOperation(editor, save.controller, target, uploadPanoramaView),
    }
  })
  useEffect(() => {
    op?.single.activate()
    op?.grid.activate()
    return () => {
      op?.single.dispose()
      op?.grid.dispose()
    }
  }, [op])
  useEffect(() => {
    if (!host || !asset) return
    setReady(false)
    setError('')
    let renderer: PanoramaController | undefined
    try {
      renderer = createPanoramaRenderer(
        host,
        asset.url,
        () => setReady(true),
        () => setError('全景图载入失败'),
        overview,
        latestView.current,
        (next) => {
          latestView.current = next
          setView(next)
        },
      )
      setController(renderer)
    } catch {
      setError('当前设备无法打开全景预览')
    }
    return () => {
      renderer?.dispose()
      setController(undefined)
    }
  }, [asset, host, overview, attempt])
  async function capture(kind: PanoramaCaptureKind) {
    if (busy || !asset || !op || !save) return
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    try {
      const c = controller
      if (!c) throw new Error('全景预览尚未就绪')
      setPending(kind)
      if (kind === 'current') await op.single.run(() => c.capture())
      else {
        const views = getPanoramaCaptureViews(kind, c.getView())
        await op.grid.run(kind === 'four' ? 2 : 3, kind === 'four' ? 2 : 4, async () => {
          const items = []
          for (const [i, v] of views.entries()) {
            const blob = await c.capture(v)
            items.push({ id: '视角 ' + (i + 1), blob, width: 1, height: 1 })
          }
          return items
        })
      }
      onBusyChange?.(false)
      onClose()
    } catch (e) {
      setError(e instanceof Error ? e.message : '保存失败')
      if (!op.single.frozen && !op.grid.frozen) setPending(undefined)
    } finally {
      onBusyChange?.(false)
      setBusy(false)
    }
  }
  const actions = [
    { label: '退出全景预览', Icon: LogOut, action: onClose },
    { label: '截取当前视角', Icon: Camera, action: () => void capture('current'), kind: 'current' },
    { label: '四视角', Icon: Grid2X2, action: () => void capture('four'), kind: 'four' },
    { label: '十二视角', Icon: Grid3X3, action: () => void capture('twelve'), kind: 'twelve' },
    { label: '重置视角', Icon: RotateCcw, action: () => controller?.reset() },
    { label: '辅助线', Icon: Hash, action: () => setGuides(!guides), pressed: guides },
    {
      label: overview ? '收起全景总览' : '全景总览',
      Icon: overview ? Minimize2 : Maximize2,
      action: () => setOverview(!overview),
      pressed: overview,
    },
  ]
  const toolbar = (
    <div
      role="toolbar"
      data-canvas-controls
      aria-label="全景工具栏"
      className="nodrag nopan nowheel pointer-events-auto flex h-10 w-max max-w-[calc(100vw-24px)] items-center gap-1.5 overflow-x-auto rounded-dialog border border-line bg-surface/95 px-2 shadow-panel backdrop-blur"
    >
      {actions.map(({ Icon, label, action, kind, pressed }, i) => (
        <span key={i} className="flex shrink-0 items-center gap-1.5">
          {i === 1 && <span aria-hidden className="mx-1 h-4 w-px bg-line" />}
          <Tooltip content={label}>
            <Button
              variant="ghost"
              size="icon"
              aria-label={label}
              aria-pressed={pressed}
              disabled={
                busy ||
                (i > 0 && !ready) ||
                (!!kind && (!writable || (!!pending && pending !== kind)))
              }
              className="size-8 aria-pressed:bg-surface-hover"
              onClick={action}
            >
              <Icon className="size-3.5" />
            </Button>
          </Tooltip>
        </span>
      ))}
    </div>
  )
  const viewport = (
    <>
      <div
        ref={setHost}
        aria-label="全景视图"
        className="absolute inset-0 overflow-hidden rounded-[inherit]"
      />
      {ready && (
        <>
          {guides && <PanoramaGuides />}
          <PanoramaDirection view={view} />
        </>
      )}
      <Button
        variant="ghost"
        size="icon"
        aria-label="关闭全景预览"
        className="absolute top-2 right-2 size-8 bg-surface/85"
        disabled={busy}
        onClick={onClose}
      >
        <LogOut className="size-3.5" />
      </Button>
      {error && (
        <FormError>
          {error}
          {!ready && (
            <Button size="sm" variant="ghost" onClick={() => setAttempt((a) => a + 1)}>
              重试
            </Button>
          )}
        </FormError>
      )}
    </>
  )
  return (
    <InlineImageTool
      label="720° 全景"
      busy={busy}
      canEscape={() => !overview}
      onClose={onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>('.react-flow__node[data-id="' + CSS.escape(nodeId) + '"]')
          ?.focus({ preventScroll: true })
      }
    >
      {overview ? (
        <Dialog.Root
          open
          onOpenChange={(v) => {
            if (!v && !busy) setOverview(false)
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[140] bg-black/75" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed top-1/2 left-1/2 z-[141] h-[min(1000px,calc(100dvh-32px))] w-[min(1280px,calc(100vw-32px))] -translate-1/2 overflow-hidden rounded-dialog border border-line bg-panel"
            >
              <Dialog.Title className="sr-only">全景总览</Dialog.Title>
              {viewport}
              <div className="pointer-events-none absolute inset-x-0 top-3 flex justify-center">
                {toolbar}
              </div>
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      ) : (
        <>
          {frame && (
            <div
              data-canvas-controls
              className="nodrag nopan pointer-events-auto fixed overflow-hidden rounded-content"
              style={frame}
            >
              {viewport}
            </div>
          )}
          <NodeToolbar nodeId={nodeId} isVisible position={Position.Top} offset={38}>
            {toolbar}
          </NodeToolbar>
        </>
      )}
    </InlineImageTool>
  )
}
