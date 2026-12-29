import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import { selectableOutputs } from '@/pages/canvas/editor/image/outputs'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'

export function ImageOutputSelector({
  nodeId,
  task,
  assetId,
  writable,
}: {
  nodeId: string
  task?: ImageTask
  assetId?: string
  writable: boolean
}) {
  const editor = useCanvasEditor()
  if (!task || task.status !== 'succeeded') return null
  const outputs = selectableOutputs(task)
  if (outputs.length < 2) return null
  return (
    <div
      role="group"
      aria-label="图片结果"
      data-canvas-controls
      className="nodrag nopan nowheel absolute inset-x-2 bottom-2 flex gap-1 overflow-x-auto rounded-lg bg-black/70 p-1"
    >
      {outputs.map((output, index) => (
        <Button
          key={output.id}
          aria-label={`选择结果 ${index + 1}${output.name ? `：${output.name}` : ''}`}
          aria-pressed={output.asset.id === assetId}
          disabled={!writable}
          className="size-10 shrink-0 overflow-hidden rounded-[var(--radius-control)] border border-transparent p-0 aria-pressed:border-selection"
          onClick={() => editor.commands.selectImageOutput(nodeId, task.id, output.asset.id)}
        >
          <CanvasPreviewImage
            asset={output.asset}
            alt={output.name || `结果 ${index + 1}`}
            draggable={false}
            className="size-full object-contain"
          />
        </Button>
      ))}
    </div>
  )
}
