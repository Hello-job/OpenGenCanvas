import { GenerationCredits } from '@/components/credits/generation-credits'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { useContext } from 'react'
import { useStore } from 'zustand'
import { ArrowUp } from 'lucide-react'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { IconButton } from '@openmera/ui/components/ui/button'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import {
  useImageNodeTask,
  useCanvasGenerationPrice,
} from '@/pages/canvas/hooks/use-canvas-image-data'
import { isActiveTask } from '@/pages/canvas/editor/image/generation'

export function MediaGenerateButton({ nodeId }: { nodeId: string }) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(nodeId)
  const { catalog } = useCanvasModels(editor)
  const generation = useContext(ImageGenerationContext)
  const task = useImageNodeTask(editor, nodeId)
  const submission = useStore(editor.images.state, (s) => s.submissions[nodeId])
  const running = submission?.pending || isActiveTask(task)
  const { blocked, cost, estimatedCredits, binding } = useCanvasGenerationPrice(
    editor,
    nodeId,
    catalog,
    writable && !running && !submission?.retryable,
    { bindSingle: true },
  )
  return (
    <div className="ml-auto flex items-center gap-2">
      <GenerationCredits amount={estimatedCredits} description={cost} />
      <IconButton
        className="size-8 rounded-[var(--radius-action)] bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-accent disabled:text-muted-foreground"
        disabled={!writable || !generation || !!running || (!!blocked && !submission?.retryable)}
        aria-label={submission?.retryable ? '重试提交' : '生成'}
        title={
          running ? '任务处理中' : submission?.retryable ? '使用原请求重试提交' : blocked || '生成'
        }
        onClick={() => void generation?.submit(nodeId, binding)}
      >
        <ArrowUp size={14} />
      </IconButton>
    </div>
  )
}
