import { isTimelineNode } from '../../../editor/video/timeline-node'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useRef, useState, useContext, useEffect, type ReactNode } from 'react'
import { useStore } from 'zustand'
import { PersistenceContext, useCanvasEditor } from '../../context'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import { imageResultPosition } from '../../../editor/image/result-position'
import type { CanvasNode } from '../../../editor/document'

export function ProductionDialog({
  title,
  children,
  error,
  busy,
  close,
}: {
  title: string
  children: ReactNode
  error: string
  busy: boolean
  close: () => void
}) {
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open && !busy) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[140] bg-black/65" />
        <Dialog.Content
          data-canvas-controls
          aria-describedby={undefined}
          className="nodrag nowheel nopan fixed top-1/2 left-1/2 z-[141] max-h-[90vh] w-[min(960px,94vw)] -translate-1/2 space-y-3 overflow-auto rounded-dialog border border-line bg-panel p-4 text-sm text-foreground shadow-panel"
        >
          <div className="flex items-center justify-between">
            <Dialog.Title className="text-sm font-medium">{title}</Dialog.Title>
            <Button variant="ghost" className="h-8" disabled={busy} onClick={close}>
              关闭
            </Button>
          </div>
          {children}
          {error && <FormError>{error}</FormError>}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
export function downloadBlob(blob: Blob, name: string) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = name
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 15000)
}
export function canvasBlob(canvas: HTMLCanvasElement, format = 'image/png') {
  return new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('导出失败'))), format, 0.96),
  )
}

export function useProductionTool(props: ToolWorkspaceProps) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext)
  const node = useStore(editor.document, (s) => s.nodes.find((n) => n.id === props.nodeId))
  const [initial] = useState(() => ({
    hydration: editor.read().hydration,
    asset: node?.data.result?.id,
    timeline: isTimelineNode(node),
  }))
  const [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  const active = useRef<AbortController | null>(null)
  const receipt = useRef<string | undefined>(undefined)
  useEffect(() => () => active.current?.abort(), [])
  function check() {
    const state = editor.read(),
      current = state.nodes.find((n) => n.id === props.nodeId)
    if (
      !save ||
      !current ||
      !editor.canEditNode(props.nodeId) ||
      initial.hydration !== state.hydration ||
      current.data.result?.id !== initial.asset
    )
      throw new Error('原节点已变化或不可编辑，请重新打开工具')
    return { current, controller: save.controller }
  }
  async function run(fn: (signal: AbortSignal) => Promise<void>) {
    if (active.current) return
    const controller = new AbortController()
    active.current = controller
    props.onBusyChange?.(true)
    setBusy(true)
    setError('')
    let done = false
    try {
      if (!receipt.current) await fn(controller.signal)
      else if (!editor.read().nodes.some((n) => n.id === receipt.current))
        throw new Error('导出结果已撤销')
      await save?.controller.flush()
      done = true
    } catch (e) {
      if (!controller.signal.aborted) setError(e instanceof Error ? e.message : '处理失败')
    } finally {
      props.onBusyChange?.(false)
      active.current = null
      setBusy(false)
    }
    if (done) props.onClose()
  }
  async function output(blob: Blob, label: string, svg?: string, signal = active.current?.signal) {
    signal?.throwIfAborted()
    const { controller } = check()
    const kind = blob.type === 'video/mp4' ? 'video' : 'image'
    if (blob.size > (kind === 'video' ? 256 : 30) * 1024 * 1024)
      throw new Error('导出文件过大，请缩小尺寸')
    const result = await uploadCanvasMedia(
      {
        ...(await controller.beforeOperation()),
        requestId: crypto.randomUUID(),
        kind,
        purpose: 'upload',
      },
      blob,
      signal,
    )
    signal?.throwIfAborted()
    const { current } = check()
    if (kind === 'video' && !current.data.result && !initial.timeline) {
      editor.commands.replaceMedia(current.id, result)
      receipt.current = current.id
      return
    }
    if (svg && (current.data.authoring?.svg || !current.data.result)) {
      editor.commands.replaceMedia(current.id, result, current.data.result?.id)
      editor.commands.setAuthoring(current.id, { svg })
      receipt.current = current.id
      return
    }
    const state = editor.read()
    const out: CanvasNode = {
      id: crypto.randomUUID(),
      schemaVersion: 1,
      type: kind,
      name: label,
      position: current.position,
      data: { text: '', prompt: '', result, ...(svg ? { authoring: { svg } } : {}) },
    }
    out.position = imageResultPosition(current, out, state.nodes, state.catalog)
    editor.commands.insertGraph(
      {
        nodes: [out],
        edges: [
          { source: current.id, target: out.id, id: crypto.randomUUID(), order: 0, derived: true },
        ],
      },
      out.id,
    )
    receipt.current = out.id
  }
  return {
    node,
    editor,
    save,
    check,
    output,
    run,
    setError,
    dialog: { error, busy, close: props.onClose },
  }
}
