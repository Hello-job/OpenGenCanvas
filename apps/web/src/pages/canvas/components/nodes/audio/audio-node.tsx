import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { useEffect, useRef, useState } from 'react'
import { Download } from 'lucide-react'
import { AudioIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { NodeToolbar, Position } from '@xyflow/react'
import { useStore } from 'zustand'
import { ToolWorkspaceTrigger } from '@/pages/canvas/components/tools/workspace-trigger'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { audioPolicy } from '@/pages/canvas/editor/nodes/audio'
import { isAudioAsset, type AudioAsset } from '@/pages/canvas/editor/audio/assets'
import { useAudioWaveform } from '@/hooks/use-audio-waveform'
import { useInlineImageToolActive } from '@/pages/canvas/components/tools/workspace-context'
import { defineNodeView, type NodeViewProps } from '../registry'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { AudioWaveform } from './waveform'
import { audioTools, audioWorkspaces } from './tools'
import { AudioEditor } from './audio-editor'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { ImageTaskStatus } from '@/pages/canvas/components/nodes/image/task-status'
import { NodeHistoryButton } from '../generation-history/node-history-button'
import { hasPinnedHistoryResult } from '@/pages/canvas/editor/image/outputs'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'

function AudioNode(props: NodeViewProps) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(props.node.id)
  const single = useStore(editor.session, (state) => state.selectedId === props.node.id)
  const editing = useInlineImageToolActive(props.node.id)
  const task = useImageNodeTask(editor, props.node.id)
  const asset =
    !writable &&
    task?.kind === 'audio' &&
    task.id !== props.node.data.authoring?.mutedTaskId &&
    task.status === 'succeeded' &&
    !hasPinnedHistoryResult(props.node, task.id)
      ? ((props.node.data.outputSelection?.taskId === task.id
          ? task.audioOutputs?.find(
              (output) => output.asset.id === props.node.data.outputSelection?.assetId,
            )?.asset
          : undefined) ?? task.result)
      : props.node.data.result
  return (
    <CanvasNodeShell {...props}>
      {isAudioAsset(asset) && (
        <NodeToolbar
          isVisible={props.selected && single && !editing}
          position={Position.Top}
          offset={34}
        >
          <section
            aria-label="音频工具栏"
            data-image-toolbar-node={props.node.id}
            data-canvas-controls
            className="nodrag nopan nowheel flex w-max items-center rounded-xl border border-line bg-surface p-0.5"
          >
            {writable &&
              audioWorkspaces.map((tool) => (
                <ToolWorkspaceTrigger key={tool.id} tool={tool} nodeId={props.node.id} />
              ))}
            {task?.kind === 'audio' &&
              task.status === 'succeeded' &&
              (task.audioOutputs?.length ?? 0) > 1 && (
                <Select
                  value={asset.id}
                  disabled={!writable}
                  onValueChange={(id) =>
                    editor.commands.selectAudioOutput(props.node.id, task.id, id)
                  }
                >
                  <SelectTrigger
                    aria-label="音频结果"
                    className="h-8 max-w-40 border-0 bg-transparent"
                  >{`结果 ${(task.audioOutputs?.find((o) => o.asset.id === asset.id)?.index ?? 0) + 1}`}</SelectTrigger>
                  <SelectContent>
                    {task.audioOutputs?.map((o) => (
                      <SelectItem key={o.id} value={o.asset.id} label={`结果 ${o.index + 1}`}>
                        {o.name || `结果 ${o.index + 1}`}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            <IconButton
              aria-label="下载音频"
              onClick={() => {
                const link = document.createElement('a')
                link.href = `${asset.url}?download=1`
                link.download = ''
                link.click()
              }}
            >
              <Download />
            </IconButton>
          </section>
        </NodeToolbar>
      )}
      <div className="relative h-full overflow-hidden rounded-[calc(var(--radius-content)-1px)]">
        {isAudioAsset(asset) ? (
          <AudioPlayer key={asset.id} {...props} asset={asset} />
        ) : (
          <div className="flex h-full items-center justify-center text-soft">
            <AudioIcon className="size-12" strokeWidth={1.25} aria-hidden />
          </div>
        )}
        <ImageTaskStatus nodeId={props.node.id} />
        {!editing && (
          <NodeHistoryButton nodeId={props.node.id} name={props.node.name} kind="audio" />
        )}
      </div>
    </CanvasNodeShell>
  )
}

function AudioPlayer({ node, selected, asset }: NodeViewProps & { asset: AudioAsset }) {
  const [duration, setDuration] = useState(0),
    [failed, setFailed] = useState(false)
  const editing = useInlineImageToolActive(node.id)
  const waveform = useAudioWaveform(asset, duration, selected && !editing)
  const audioRef = useRef<HTMLAudioElement>(null)
  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [])
  return (
    <div
      className="flex h-full flex-col justify-center gap-2 px-3 py-2 text-sm"
      data-canvas-controls
    >
      <div className="flex h-12 items-center justify-center overflow-hidden">
        {failed ? (
          <Alert>音频无法播放，请重新上传</Alert>
        ) : waveform?.peaks ? (
          <AudioWaveform peaks={waveform.peaks} />
        ) : waveform?.error ? (
          <p role="status" className="truncate text-soft" title={waveform.error}>
            {waveform.error}
          </p>
        ) : selected && !editing && duration > 0 ? (
          <Spinner aria-label="读取波形" className="text-soft" />
        ) : (
          <AudioIcon className="size-3.5 text-soft" />
        )}
      </div>
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Uploaded audio has no supplied transcript; keep native keyboard-accessible playback and seeking. */}
      <audio
        ref={audioRef}
        controls
        preload="metadata"
        src={asset.url}
        data-audio-node-id={node.id}
        aria-label={node.name}
        className="nodrag nopan h-10 w-full"
        onLoadedMetadata={(event) =>
          setDuration(
            Number.isFinite(event.currentTarget.duration) ? event.currentTarget.duration : 0,
          )
        }
        onError={() => setFailed(true)}
      />
    </div>
  )
}

export const audioDefinition = defineNodeView(audioPolicy, {
  label: '音频',
  Icon: AudioIcon,
  Component: AudioNode,
  Editor: AudioEditor,
  tools: audioTools,
  workspaces: audioWorkspaces,
})
