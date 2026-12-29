import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { useState } from 'react'
import { useStore } from 'zustand'
import { Download, Minus, Plus, RotateCcw, X } from 'lucide-react'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useImagePreview } from '@/pages/canvas/hooks/use-image-preview'
import { selectedImageResult } from '@/pages/canvas/editor/image/outputs'
import { LayerScene } from '../layers/scene'
import { cn } from '@opengencanvas/ui/lib/utils'

export default function ImagePreviewWorkspace({ nodeId, onClose }: ToolWorkspaceProps) {
  const editor = useCanvasEditor()
  const node = useStore(editor.document, (state) => state.nodes.find((item) => item.id === nodeId))
  const task = useImageNodeTask(editor, nodeId)
  const writable = useStore(editor.session, (state) => state.writable)
  const source =
    !writable && node && task?.status === 'succeeded'
      ? (selectedImageResult(node, task) ?? node.data.result)
      : node?.data.result
  const { stage, image, state, dragging, zoom, reset, gestures } = useImagePreview()
  const [error, setError] = useState(false)
  if (node?.data.layerComposition) {
    const doc = node.data.layerComposition
    return (
      <Dialog.Root
        open
        onOpenChange={(open) => {
          if (!open) onClose()
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/95" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-0 z-[101] flex flex-col text-sm text-white focus:outline-none"
          >
            <header className="flex min-h-16 items-center justify-between border-b border-white/10 px-5">
              <Dialog.Title className="text-sm font-normal">{node.name}</Dialog.Title>
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="关闭预览"
                onClick={onClose}
              >
                <X />
              </IconButton>
            </header>
            <div className="grid min-h-0 flex-1 place-items-center p-6">
              <div
                style={{
                  aspectRatio: doc.width / doc.height,
                  width: `min(calc(100vw - 48px), calc((100vh - 112px) * ${doc.width / doc.height}), ${doc.width}px)`,
                }}
              >
                <LayerScene doc={doc} />
              </div>
            </div>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    )
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/95" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[101] flex flex-col text-sm text-white focus:outline-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            document
              .querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
              ?.focus({ preventScroll: true })
          }}
        >
          <header className="flex min-h-16 flex-wrap items-center justify-between gap-3 border-b border-white/10 bg-black/75 px-5 py-3 shadow-panel backdrop-blur">
            <div className="min-w-0">
              <Dialog.Title className="truncate text-sm font-normal">
                {node?.name ?? '图片预览'}
              </Dialog.Title>
              {source && (
                <p className="mt-1 text-sm text-white/70">
                  {source.width} × {source.height} · {Math.round(state.scale * 100)}%
                </p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="缩小预览"
                disabled={state.scale <= 0.5}
                onClick={() => zoom(-0.25)}
              >
                <Minus />
              </IconButton>
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="放大预览"
                disabled={state.scale >= 5}
                onClick={() => zoom(0.25)}
              >
                <Plus />
              </IconButton>
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="重置预览"
                onClick={reset}
              >
                <RotateCcw />
              </IconButton>
              <Button
                variant="ghost"
                disabled={!source}
                className="h-9 gap-2 rounded-lg border border-white/15 px-3 text-sm text-white hover:bg-white/10 hover:text-white"
                onClick={() => {
                  if (!source) return
                  const link = document.createElement('a')
                  link.href = `${source.url}?download=1`
                  link.download = ''
                  link.click()
                }}
              >
                <Download className="size-3.5" />
                下载
              </Button>
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="关闭预览"
                onClick={onClose}
              >
                <X />
              </IconButton>
            </div>
          </header>
          <div
            ref={stage}
            className={cn(
              'relative flex min-h-0 flex-1 touch-none items-center justify-center overflow-hidden bg-canvas px-6 py-6 sm:px-16',
              dragging ? 'cursor-grabbing' : 'cursor-grab',
            )}
            onDoubleClick={reset}
            {...gestures}
          >
            {source && !error ? (
              <img
                ref={image}
                src={source.url}
                alt={node?.name ?? '图片'}
                draggable={false}
                onError={() => setError(true)}
                className="max-h-full max-w-full object-contain select-none"
                style={{
                  transform: `translate(${state.x}px, ${state.y}px) scale(${state.scale})`,
                }}
              />
            ) : (
              <Alert>{source ? '图片加载失败，请关闭后重试' : '图片已不可用'}</Alert>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
