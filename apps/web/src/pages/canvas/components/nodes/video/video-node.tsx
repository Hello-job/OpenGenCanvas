import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { memo, useContext } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { Download } from 'lucide-react'
import { ActiveToolWorkspaceContext } from '@/pages/canvas/components/tools/workspace-context'
import { ToolWorkspaceTrigger } from '@/pages/canvas/components/tools/workspace-trigger'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { VideoPlayer } from './player'
import { useStore } from 'zustand'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { ImageTaskStatus } from '@/pages/canvas/components/nodes/image/task-status'
import type { NodeViewProps } from '../registry'
import { NodeHistoryButton } from '../generation-history/node-history-button'
import { hasPinnedHistoryResult } from '@/pages/canvas/editor/image/outputs'

export const VideoNode = memo(function VideoNode(props: NodeViewProps) {
  const { Icon } = props.definition
  const editor = useCanvasEditor()
  const task = useImageNodeTask(editor, props.node.id)
  const writable = useCanvasNodeWritable(props.node.id)
  const single = useStore(editor.session, (s) => s.selectedId === props.node.id)
  const active = useContext(ActiveToolWorkspaceContext)
  const toolbarVisible = props.selected && single
  const result =
    !writable &&
    task?.kind === 'video' &&
    task.id !== props.node.data.authoring?.mutedTaskId &&
    task.status === 'succeeded' &&
    !hasPinnedHistoryResult(props.node, task.id)
      ? task.result
      : props.node.data.result
  return (
    <CanvasNodeShell {...props}>
      {result?.contentType === 'video/mp4' && (
        <NodeToolbar isVisible={toolbarVisible} position={Position.Top} offset={34}>
          <VideoActionToolbar
            definition={props.definition}
            nodeId={props.node.id}
            writable={writable}
            url={result.url}
          />
        </NodeToolbar>
      )}
      <div className="relative grid h-full place-items-center overflow-hidden rounded-[calc(var(--radius-content)-1px)] text-muted-foreground">
        {result?.contentType === 'video/mp4' ? (
          <VideoPlayer
            src={result.url}
            name={props.node.name}
            nodeId={props.node.id}
            selected={toolbarVisible}
            canCapture={writable}
            trimming={active?.nodeId === props.node.id && active.id === 'video.trim'}
          />
        ) : (
          <Icon size={48} strokeWidth={1.25} aria-hidden />
        )}
        <ImageTaskStatus nodeId={props.node.id} emptyMedia={!result} />
        <NodeHistoryButton nodeId={props.node.id} name={props.node.name} kind="video" />
      </div>
    </CanvasNodeShell>
  )
})

function VideoActionToolbar({
  definition,
  nodeId,
  writable,
  url,
}: {
  definition: NodeViewProps['definition']
  nodeId: string
  writable: boolean
  url: string
}) {
  return (
    <section
      aria-label="视频工具栏"
      data-image-toolbar-node={nodeId}
      data-canvas-controls
      className="nodrag nopan nowheel flex w-max flex-nowrap items-center gap-0 rounded-xl border border-line bg-surface p-0.5 whitespace-nowrap [&>button]:shrink-0"
    >
      {definition.workspaces
        ?.filter((tool) => writable || tool.readOnly)
        .map((tool) => (
          <ToolWorkspaceTrigger key={tool.id} tool={tool} nodeId={nodeId} />
        ))}
      <IconButton
        aria-label="下载视频"
        onClick={() => {
          const link = document.createElement('a')
          link.href = `${url}?download=1`
          link.download = ''
          link.click()
        }}
      >
        <Download />
      </IconButton>
    </section>
  )
}
