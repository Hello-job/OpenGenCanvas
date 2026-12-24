import { GenerationCredits } from '@/components/credits/generation-credits'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { submitAndWait } from '../editor/groups/execution'
import { useContext, useEffect, useState, useRef } from 'react'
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
  const count = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === nodeId)?.data.authoring?.videoCount ?? 1,
  )
  const stop = useRef(false)
  const [index, setIndex] = useState(0),
    [error, setError] = useState('')
  useEffect(
    () => () => {
      stop.current = true
    },
    [],
  )
  const running = !!index || submission?.pending || isActiveTask(task)
  const { blocked, retryQuote, deferred, cost, estimatedCredits, binding } =
    useCanvasGenerationPrice(
      editor,
      nodeId,
      catalog,
      writable && !running && !submission?.retryable,
      { bindSingle: count === 1, count },
    )
  const generate = async () => {
    if (!generation || running) return
    setError('')
    if (count === 1 || submission?.retryable) return generation.submit(nodeId, binding)
    stop.current = false
    const initial = editor.read()
    const source = initial.nodes.find((n) => n.id === nodeId)
    try {
      for (let i = 1; i <= count && !stop.current; i++) {
        const state = editor.read(),
          current = state.nodes.find((n) => n.id === nodeId)
        if (
          state.hydration !== initial.hydration ||
          !current ||
          current.data.prompt !== source?.data.prompt ||
          JSON.stringify(current.data.generation) !== JSON.stringify(source?.data.generation)
        )
          throw new Error('输入已变化，后续候选已停止')
        setIndex(i)
        await submitAndWait(editor, nodeId, generation.submit, () => stop.current)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : '候选生成失败')
    } finally {
      setIndex(0)
    }
  }
  return (
    <div className="ml-auto flex items-center gap-2">
      {index > 0 && (
        <button
          type="button"
          onClick={() => {
            stop.current = true
          }}
        >
          停止后续 {index}/{count}
        </button>
      )}
      {error && <span role="alert">{error}</span>}
      <GenerationCredits
        amount={estimatedCredits}
        description={cost}
        onRetry={retryQuote}
        deferred={deferred}
      />
      <IconButton
        className="size-8 rounded-[var(--radius-action)] bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-accent disabled:text-muted-foreground"
        disabled={!writable || !generation || !!running || (!!blocked && !submission?.retryable)}
        aria-label={submission?.retryable ? '重试提交' : '生成'}
        title={
          running ? '任务处理中' : submission?.retryable ? '使用原请求重试提交' : blocked || '生成'
        }
        onClick={() => void generate()}
      >
        <ArrowUp size={14} />
      </IconButton>
    </div>
  )
}
