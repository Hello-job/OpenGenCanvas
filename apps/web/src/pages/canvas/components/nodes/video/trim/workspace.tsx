import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { Check, Magnet, Repeat2, X } from 'lucide-react'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useTrimPreview } from '@/pages/canvas/hooks/use-media-trim-preview'
import { useMediaEditTool } from '@/pages/canvas/hooks/use-media-edit-tool'
import { trimVideo } from '@/lib/media/video/trim-export'
import { createThumbnailStrip } from '@/pages/canvas/editor/video/trim/thumbnails'
import { formatVideoTime } from '@/lib/media/video/frame'
import { MediaTrimSelection } from '@/pages/canvas/components/tools/media-trim-selection'

export default function VideoTrimWorkspace(props: ToolWorkspaceProps) {
  const [video, setVideo] = useState<HTMLVideoElement | null>(null)
  useEffect(() => {
    setVideo(
      document.querySelector<HTMLVideoElement>(
        `video[data-video-node-id="${CSS.escape(props.nodeId)}"]`,
      ),
    )
  }, [props.nodeId])
  return video ? <VideoTrimPanel {...props} video={video} /> : null
}

function VideoTrimPanel(props: ToolWorkspaceProps & { video: HTMLVideoElement }) {
  const tool = useMediaEditTool(props, 'trim')
  const [loop, setLoop] = useState(true),
    [snap, setSnap] = useState(true)
  const videoRef = useRef(props.video)
  const preview = useTrimPreview(videoRef, loop)
  const [thumbnails, setThumbnails] = useState<string[]>([])
  useEffect(() => {
    const abort = new AbortController()
    void createThumbnailStrip(tool.asset!.url, abort.signal)
      .then((items) => {
        if (!abort.signal.aborted) setThumbnails(items)
      })
      .catch(() => {})
    return () => abort.abort()
  }, [tool.asset])
  const confirm = () =>
    tool.run(async (signal, onProgress) => [
      {
        kind: 'video',
        label: '裁剪',
        blob: await trimVideo({ src: tool.asset!.url, range: preview.range, signal, onProgress }),
      },
    ])
  const disabled =
    tool.busy || tool.operation.frozen || tool.invalid || preview.error || !preview.duration
  return (
    <InlineImageTool
      label="视频裁剪"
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
        <VideoTrimControls nodeId={props.nodeId}>
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <IconButton
                aria-label="关闭视频裁剪"
                disabled={tool.busy && tool.operation.frozen}
                onClick={tool.close}
              >
                <X />
              </IconButton>
              <span className="tabular-nums">
                {formatVideoTime(preview.range[0])} – {formatVideoTime(preview.range[1])}
              </span>
            </div>
            <div className="flex items-center gap-1">
              <IconButton
                aria-label="整秒吸附"
                aria-pressed={snap}
                disabled={tool.busy}
                onClick={() => setSnap(!snap)}
              >
                <Magnet />
              </IconButton>
              <IconButton
                aria-label="循环选区"
                aria-pressed={loop}
                disabled={tool.busy}
                onClick={() => setLoop(!loop)}
              >
                <Repeat2 />
              </IconButton>
              <Button
                size="sm"
                variant="secondary"
                disabled={tool.busy || tool.invalid || (!tool.operation.frozen && !!disabled)}
                onClick={() => void confirm()}
              >
                {tool.busy ? <Spinner aria-hidden /> : <Check className="size-3.5" />}
                {tool.busy
                  ? tool.progress === null
                    ? '处理中…'
                    : `${tool.progress}%`
                  : tool.operation.frozen
                    ? '重试保存'
                    : '裁剪'}
              </Button>
            </div>
          </div>
          <div className="relative mx-2 h-16 rounded-lg bg-black/40">
            <div aria-hidden="true" className="absolute inset-0 flex overflow-hidden rounded-lg">
              {thumbnails.map((src, index) => (
                <img key={index} src={src} alt="" className="h-full min-w-0 flex-1 object-cover" />
              ))}
            </div>
            {preview.duration > 0 && (
              <MediaTrimSelection
                range={preview.range}
                duration={preview.duration}
                snap={snap}
                disabled={!!disabled}
                onChange={preview.changeRange}
                onDragStart={preview.beginDrag}
                onDragEnd={preview.endDrag}
              />
            )}
          </div>
          {(tool.error || preview.error) && (
            <FormError>{tool.error || '视频无法读取，请重新上传'}</FormError>
          )}
        </VideoTrimControls>
      </NodeToolbar>
    </InlineImageTool>
  )
}

function VideoTrimControls({ nodeId, children }: { nodeId: string; children: ReactNode }) {
  const panelRef = useRef<HTMLElement>(null)
  useImageWorkspaceFit(nodeId, panelRef)
  return (
    <section
      ref={panelRef}
      data-canvas-controls
      className="nodrag nopan nowheel pointer-events-auto w-[min(480px,calc(100vw-24px))] rounded-xl border border-line bg-surface p-3 text-sm shadow-panel"
    >
      {children}
    </section>
  )
}
