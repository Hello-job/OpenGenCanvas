import { useStore } from 'zustand'
import { Check, Download, RotateCcw, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { videoEditorMessages as copy } from '@/i18n/messages/video-editor'
import { useCanvasEditor } from '../../context'

export function TimelineExportStatus({ nodeId }: { nodeId: string }) {
  const runtime = useCanvasEditor().timelineExports
  const task = useStore(runtime.store, (state) => state.tasks.get(nodeId))
  if (!task) return null
  const running = task.status === 'running'
  const cancel = () => runtime.cancel(nodeId)
  return (
    <div
      data-video-export-status={task.status}
      className="nodrag nopan nowheel flex w-full min-w-0 items-center justify-center gap-3 rounded-control bg-panel p-3 text-sm text-foreground"
      onPointerDown={(event) => event.stopPropagation()}
      onDoubleClick={(event) => event.stopPropagation()}
    >
      {running ? (
        <>
          <span role="status">{copy.exportingButton}</span>
          <progress
            className="h-2 min-w-0 flex-1 accent-foreground"
            aria-label={copy.exportingButton}
            max={100}
            value={task.progress}
          />
          <span className="tabular-nums">{task.progress}%</span>
          <Button variant="outline" size="sm" onClick={cancel}>
            {copy.cancelExport}
          </Button>
        </>
      ) : (
        <>
          <span role="status" className="flex flex-1 items-center gap-2">
            {task.status === 'completed' ? (
              <>
                <Check aria-hidden className="size-4" />
                {copy.exportComplete}
              </>
            ) : (
              copy.exportFailed
            )}
          </span>
          {task.status === 'failed' ? (
            <Button size="sm" onClick={task.retry}>
              <RotateCcw aria-hidden className="size-4" />
              {copy.retryExport}
            </Button>
          ) : (
            task.download && (
              <Button variant="outline" size="sm" onClick={task.download}>
                <Download aria-hidden className="size-4" />
                {copy.download}
              </Button>
            )
          )}
          <Button variant="ghost" size="sm" onClick={cancel} aria-label={copy.dismissExport}>
            <X aria-hidden className="size-4" />
          </Button>
        </>
      )}
    </div>
  )
}
