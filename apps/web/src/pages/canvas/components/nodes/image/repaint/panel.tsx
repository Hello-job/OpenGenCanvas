import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
// Tamen's top drawing toolbar, checkerboard preview and bottom prompt/controls layout.
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import { Brush, Eraser, Square, Undo2, Redo2, RotateCcw, X, ArrowUp } from 'lucide-react'
import type { ReactNode } from 'react'
import type {
  RepaintController,
  RepaintTool,
} from '@/pages/canvas/hooks/use-image-repaint-controller'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { cn } from '@opengencanvas/ui/lib/utils'

export function RepaintPanel({
  label,
  editablePrompt,
  nodeId,
  ratio,
  controller,
  prompt,
  setPrompt,
  controls,
  busy,
  frozen,
  unavailable,
  inserted,
  error,
  submitLabel,
  onClose,
  onSubmit,
  restoreFocus,
}: {
  label: string
  editablePrompt: boolean
  nodeId: string
  ratio: number
  controller: RepaintController
  prompt: string
  setPrompt: (s: string) => void
  controls: ReactNode
  busy: boolean
  frozen: boolean
  unavailable: boolean
  inserted: boolean
  error: string
  submitLabel: string
  onClose: () => void
  onSubmit: () => void
  restoreFocus: () => void
}) {
  const { ready, error: drawingError, maskRef, previewRef } = controller
  const box = useInlineImageFrame(nodeId, ratio)
  const locked = busy || frozen || unavailable
  const tools: { id: RepaintTool; label: string; Icon: typeof Brush }[] = [
    { id: 'brush', label: '画笔', Icon: Brush },
    { id: 'rect', label: '框选', Icon: Square },
    { id: 'erase', label: '擦除蒙版', Icon: Eraser },
  ]
  return (
    <InlineImageTool
      // Fabric finishes each stroke in its document-level pointerup listener.
      documentPointerEnd
      label={`局部${label}`}
      busy={busy}
      onClose={onClose}
      restoreFocus={restoreFocus}
      onKeyDown={(e) => {
        e.stopPropagation()
        if (
          (e.metaKey || e.ctrlKey) &&
          e.key.toLowerCase() === 'z' &&
          !(e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement)
        ) {
          e.preventDefault()
          if (e.shiftKey) controller.redo()
          else controller.undo()
        }
      }}
    >
      {box && (
        <>
          <div
            className="pointer-events-auto absolute z-10 flex w-[460px] max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center justify-center gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-panel"
            style={{
              left: Math.max(
                Math.min(242, window.innerWidth / 2),
                Math.min(window.innerWidth - 242, box.left + box.width / 2),
              ),
              top: box.top - (window.innerWidth < 484 ? 96 : 56),
            }}
          >
            <IconButton
              aria-label={inserted ? '返回画布' : `取消${label}`}
              disabled={busy}
              onClick={onClose}
            >
              <X />
            </IconButton>
            <span className="mx-1 h-5 w-px bg-contrast/10" />
            {tools.map(({ id, label, Icon }) => (
              <IconButton
                key={id}
                aria-label={label}
                aria-pressed={controller.tool === id}
                disabled={locked || !ready}
                className={cn(controller.tool === id && 'bg-contrast/10')}
                onClick={() => controller.setTool(id)}
              >
                <Icon />
              </IconButton>
            ))}
            <input
              type="range"
              aria-label="画笔大小"
              min={6}
              max={80}
              value={controller.brushSize}
              disabled={locked}
              onChange={(e) => controller.setBrushSize(Number(e.target.value))}
              className="mx-2 h-8 w-20 accent-white"
            />
            <IconButton
              aria-label="撤销蒙版"
              disabled={locked || !controller.history.undo}
              onClick={controller.undo}
            >
              <Undo2 />
            </IconButton>
            <IconButton
              aria-label="重做蒙版"
              disabled={locked || !controller.history.redo}
              onClick={controller.redo}
            >
              <Redo2 />
            </IconButton>
            <IconButton
              aria-label="清空蒙版"
              disabled={locked || !controller.history.undo}
              onClick={controller.clear}
            >
              <RotateCcw />
            </IconButton>
          </div>
          <div
            className="pointer-events-auto absolute touch-none overflow-hidden rounded-[calc(var(--radius-content)-1px)] border border-selection bg-soft bg-[conic-gradient(#d8d8d8_25%,transparent_0_50%,#d8d8d8_0_75%,transparent_0)] bg-size-[16px_16px] shadow-panel"
            style={box}
          >
            <canvas
              ref={previewRef}
              aria-label={`${label}预览`}
              className="pointer-events-none absolute inset-0 size-full"
            />
            <canvas ref={maskRef} className="absolute inset-0" />
            {!ready && (
              <div role="status" className="absolute inset-0 grid place-items-center bg-black/20">
                {drawingError || '正在准备…'}
              </div>
            )}
          </div>
          <div
            className="pointer-events-auto absolute w-[min(520px,calc(100vw-32px))] -translate-x-1/2 rounded-xl border border-line bg-surface p-2 shadow-panel"
            style={{
              left: Math.max(
                Math.min(276, window.innerWidth / 2),
                Math.min(window.innerWidth - 276, box.left + box.width / 2),
              ),
              top: box.top + box.height + 12,
            }}
          >
            {editablePrompt && (
              <textarea
                aria-label={`${label}提示词`}
                placeholder="描述涂抹区域需要如何修改…"
                rows={2}
                maxLength={9000}
                value={prompt}
                disabled={locked}
                onChange={(e) => setPrompt(e.target.value)}
                className="block min-h-14 w-full resize-none rounded-lg border border-transparent bg-black/20 px-3 py-2 text-sm leading-5 outline-none placeholder:text-white/30 focus:border-border focus:bg-black/30 light:bg-field light:placeholder:text-soft light:focus:bg-muted"
              />
            )}
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-1">
              {controls}
              <Button
                variant="brand"
                disabled={
                  busy || unavailable || !ready || (!frozen && editablePrompt && !prompt.trim())
                }
                className="h-8 px-3 py-1 text-sm"
                onClick={onSubmit}
              >
                {busy ? <Spinner aria-hidden /> : <ArrowUp className="size-3.5" />}
                {submitLabel}
              </Button>
            </div>
            {(error || drawingError) && <FormError>{error || drawingError}</FormError>}
          </div>
        </>
      )}
    </InlineImageTool>
  )
}
