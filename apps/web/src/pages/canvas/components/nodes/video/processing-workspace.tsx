import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useEffect, useRef } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { X } from 'lucide-react'
import { useMediaEditTool } from '@/pages/canvas/hooks/use-media-edit-tool'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { captureVideoFrame } from '@/lib/media/video/frame-extraction'
import { separateVideo } from '@/pages/canvas/editor/video/separate/export'
import { frameLabels } from './frame-trigger'

export default function VideoProcessingWorkspace(
  props: ToolWorkspaceProps & { purpose?: 'frame' | 'separate' },
) {
  const purpose = props.purpose ?? 'frame',
    tool = useMediaEditTool(props, purpose)
  const started = useRef(false)
  const run = () =>
    tool.run(async (signal) => {
      if (purpose === 'separate') {
        const media = await separateVideo(tool.asset!.url, signal)
        return [
          { kind: 'video', blob: media.video, label: '静音视频' },
          { kind: 'audio', blob: media.audio, label: '音轨' },
        ]
      }
      const video = document.querySelector<HTMLVideoElement>(
        `video[data-video-node-id="${CSS.escape(props.nodeId)}"]`,
      )
      if (!video) throw new Error('视频尚未就绪')
      const kind = props.options?.frame ?? 'current'
      const frame = await captureVideoFrame(video, kind, signal)
      signal.throwIfAborted()
      return [{ kind: 'image', blob: frame.blob, label: frameLabels[kind] }]
    })
  useEffect(() => {
    let cancelled = false
    // Strict Effects may clean up and reattach before media export starts. Only
    // the attached workspace may own the source player and its abort signal.
    queueMicrotask(() => {
      if (!cancelled && !started.current) {
        started.current = true
        void run()
      }
    })
    return () => {
      cancelled = true
    }
  })
  return (
    <InlineImageTool
      label={purpose === 'frame' ? '视频截帧' : '音画分离'}
      busy={tool.busy && tool.operation.frozen}
      onClose={tool.close}
      restoreFocus={tool.restoreFocus}
    >
      <NodeToolbar
        nodeId={props.nodeId}
        isVisible
        position={Position.Bottom}
        offset={12}
        style={{ zIndex: 1100 }}
      >
        <section
          data-canvas-controls
          className="nodrag nopan pointer-events-auto flex max-w-[calc(100vw-24px)] items-center gap-3 rounded-xl border border-line bg-surface p-2 text-sm"
        >
          <IconButton
            aria-label="关闭视频工具"
            disabled={tool.busy && tool.operation.frozen}
            onClick={tool.close}
          >
            <X />
          </IconButton>
          {tool.busy && <Spinner aria-hidden />}
          <span role={tool.error ? 'alert' : 'status'} className={tool.error ? 'text-warning' : ''}>
            {tool.error || (purpose === 'frame' ? '正在提取帧…' : '正在分离音画…')}
          </span>
          {!tool.busy && tool.error && (
            <Button
              size="sm"
              variant="secondary"
              disabled={tool.invalid}
              onClick={() => void run()}
            >
              重试
            </Button>
          )}
        </section>
      </NodeToolbar>
    </InlineImageTool>
  )
}
