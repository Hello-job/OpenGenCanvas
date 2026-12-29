import { FormError } from '@opengencanvas/ui/components/ui/form-error'
// Tamen annotation layout: floating tool row above the source image, with inline canvas editing.
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import { Brush, MousePointer2, Square, Type, Undo2, Redo2, X, Trash2 } from 'lucide-react'
import { IconButton, PrimaryButton } from '@opengencanvas/ui/components/ui/button'
import type { AnnotationController, AnnotationTool } from '@/types/image-annotation'
import { cn } from '@opengencanvas/ui/lib/utils'

export function AnnotationPanel({
  nodeId,
  sourceUrl,
  ratio,
  controller,
  locked,
  busy,
  unavailable,
  error,
  onSave,
  onClose,
  restoreFocus,
}: {
  nodeId: string
  sourceUrl: string
  ratio: number
  controller: AnnotationController
  locked: boolean
  busy: boolean
  unavailable: boolean
  error: string
  onSave: () => void
  onClose: () => void
  restoreFocus: () => void
}) {
  const box = useInlineImageFrame(nodeId, ratio)
  const { containerRef, canvasRef, ready, error: drawingError } = controller
  const tools: { id: AnnotationTool; label: string; Icon: typeof Brush }[] = [
    { id: 'select', label: '选择标注', Icon: MousePointer2 },
    { id: 'brush', label: '标注画笔', Icon: Brush },
    { id: 'rect', label: '矩形标注', Icon: Square },
    { id: 'text', label: '文字标注', Icon: Type },
  ]
  return (
    <InlineImageTool
      // Fabric commits pointer strokes from a document-level pointerup listener.
      documentPointerEnd
      label="图片标注"
      busy={busy}
      onClose={onClose}
      restoreFocus={restoreFocus}
      canEscape={() => !controller.isEditingText()}
    >
      {box && (
        <>
          <div
            style={{
              left: Math.max(12, Math.min(window.innerWidth - 600, box.left + box.width / 2 - 300)),
              top: Math.max(12, box.top - 62),
            }}
            className="pointer-events-auto absolute flex w-[600px] max-w-[calc(100vw-24px)] flex-wrap items-center justify-center gap-1 rounded-xl border border-line bg-surface p-1.5 shadow-panel"
          >
            <IconButton aria-label="关闭标注" disabled={busy} onClick={onClose}>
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
              type="color"
              aria-label="标注颜色"
              value={controller.color}
              disabled={locked}
              onChange={(e) => controller.setColor(e.target.value)}
              className="size-8 cursor-pointer rounded border-0 bg-transparent p-1"
            />
            <input
              type="range"
              aria-label="标注粗细"
              min={1}
              max={24}
              value={controller.strokeWidth}
              disabled={locked}
              onChange={(e) => controller.setStrokeWidth(Number(e.target.value))}
              className="h-8 w-20 accent-white"
            />
            <IconButton aria-label="撤销标注" disabled={locked || !ready} onClick={controller.undo}>
              <Undo2 />
            </IconButton>
            <IconButton aria-label="重做标注" disabled={locked || !ready} onClick={controller.redo}>
              <Redo2 />
            </IconButton>
            <IconButton
              aria-label="删除选中标注"
              disabled={locked || !ready}
              onClick={controller.deleteSelected}
            >
              <Trash2 />
            </IconButton>
            <PrimaryButton
              disabled={busy || unavailable || !ready || !controller.hasAnnotations}
              onClick={onSave}
            >
              {busy ? '保存中…' : error ? '重试保存' : '保存'}
            </PrimaryButton>
          </div>
          <div
            ref={containerRef}
            className="pointer-events-auto absolute touch-none overflow-hidden rounded-[calc(var(--radius-content)-1px)] border border-selection bg-black"
            style={box}
          >
            <img
              src={sourceUrl}
              alt="待标注图片"
              draggable={false}
              className="pointer-events-none absolute inset-0 size-full object-contain"
            />
            <canvas ref={canvasRef} className="absolute inset-0" />
            {!ready && (
              <div
                role="status"
                className="pointer-events-none absolute inset-0 grid place-items-center bg-black/20"
              >
                {drawingError || '正在准备…'}
              </div>
            )}
          </div>
          {(error || drawingError) && <FormError>{error || drawingError}</FormError>}
        </>
      )}
    </InlineImageTool>
  )
}
