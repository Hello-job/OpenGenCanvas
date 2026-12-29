import { useContext, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useCanvasEditor, useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { taskErrorMessage, taskLabel, isActiveTask } from '@/pages/canvas/editor/image/generation'
import { ImageGenerationContext } from './execution-context'
import { NodeCreditShortfall } from '../node-credit-shortfall'
import { BlueFlow } from '@/pages/canvas/components/blue-flow'
import { PaintTarget, paintTaskKey } from '@/pages/canvas/components/crew/targets'
import { ImageGeneration } from '@/components/ui/beui/image-generation'
import { RotateCcw, Square } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'
import { isMediaTaskActionActive, mediaTaskActionLabel } from '@/lib/media/task-actions'
import { requestMediaTaskAction } from '@/services/api/media-task-actions'

// Shared by image, video, audio, and storyboard image nodes.
export function ImageTaskStatus({ nodeId, emptyMedia }: { nodeId: string; emptyMedia?: boolean }) {
  const editor = useCanvasEditor()
  const generation = useContext(ImageGenerationContext)
  const task = useImageNodeTask(editor, nodeId)
  const selected = useStore(editor.session, (state) => state.selectedId === nodeId)
  const writable = useCanvasNodeWritable(nodeId)
  const submission = useStore(editor.images.state, (s) => s.submissions[nodeId])
  if (
    emptyMedia &&
    submission?.errorCode === 'credit_insufficient' &&
    !submission.retryable &&
    !submission.pending &&
    !isActiveTask(task)
  ) {
    return (
      <NodeCreditShortfall
        key={submission.input.requestId}
        scopeId={submission.input.scopeId}
        amount={submission.quotedAmount}
        hasHistory={!!task}
        onClose={() => editor.images.dismissShortfall(nodeId, submission.input.requestId)}
      />
    )
  }
  const status = submission?.pending
    ? '提交中'
    : task && task.status !== 'succeeded'
      ? task.mediaAction
        ? mediaTaskActionLabel(task.mediaAction)
        : taskLabel(task)
      : ''
  const taskError =
    task?.status === 'uncertain'
      ? `${taskLabel(task)} · ${taskErrorMessage(task)}`
      : task && taskErrorMessage(task)
  const error =
    submission?.pending || isMediaTaskActionActive(task?.mediaAction)
      ? ''
      : submission?.error ||
        taskError ||
        (isActiveTask(task) && generation?.error ? '状态更新失败，正在重连' : '')
  if (!status && !error) return null
  const active = submission?.pending || isActiveTask(task)
  const paintKey = !submission?.pending && !error && paintTaskKey(task, nodeId)
  return (
    <div className="pointer-events-none absolute inset-0">
      {active && (
        <ImageGeneration
          size="fill"
          status={
            submission?.pending || task?.status === 'queued' || task?.status === 'submitting'
              ? 'queued'
              : task?.status === 'saving'
                ? 'refining'
                : 'generating'
          }
          label={status}
          showStatus={false}
          resolution=""
          activeBackground={<BlueFlow />}
        />
      )}
      {paintKey && task && <PaintTarget key={paintKey} taskKey={paintKey} status={task.status} />}
      {selected && writable && !submission?.pending && task && generation && (
        <TaskAction
          key={task.id}
          task={task}
          refresh={generation.refresh}
          acknowledge={(updated) => {
            editor.images.receiveTasks([updated])
          }}
        />
      )}
      {(error || !active || isMediaTaskActionActive(task?.mediaAction)) && (
        <div
          role={error ? 'alert' : 'status'}
          className="absolute inset-x-2 bottom-2 rounded-lg bg-black/70 px-3 py-2 text-sm text-white"
        >
          {error || status}
        </div>
      )}
    </div>
  )
}

function TaskAction({
  task,
  refresh,
  acknowledge,
}: {
  task: ImageTask
  refresh: () => void
  acknowledge: (updated: ImageTask) => void
}) {
  const confirmation = useAppConfirmation()
  const running = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const action = task.canCancel ? 'cancel' : task.canRecover ? 'recover' : undefined
  if (!action) return null
  const label = action === 'cancel' ? '取消生成' : '回查原任务'

  async function submit() {
    if (!action || running.current) return
    running.current = true
    try {
      if (action === 'cancel' && !(await confirmation('取消这次生成？'))) return
      setBusy(true)
      setError('')
      const result = await requestMediaTaskAction(task.id, action)
      acknowledge({ ...task, mediaAction: result, canCancel: false, canRecover: false })
      refresh()
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : '暂时无法处理任务')
      refresh()
    } finally {
      running.current = false
      setBusy(false)
    }
  }

  return (
    <div
      data-canvas-controls
      className="nodrag nopan pointer-events-auto absolute top-2 right-2 z-10 flex items-center gap-1"
    >
      {error && (
        <span role="alert" className="rounded-lg bg-black/70 px-2 py-1 text-sm text-white">
          {error}
        </span>
      )}
      <IconButton title={label} aria-label={label} disabled={busy} onClick={() => void submit()}>
        {action === 'cancel' ? <Square /> : <RotateCcw />}
      </IconButton>
    </div>
  )
}
