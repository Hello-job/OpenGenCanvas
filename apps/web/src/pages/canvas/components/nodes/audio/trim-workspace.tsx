import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useRef, useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { Check, Repeat2, X } from 'lucide-react'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { MediaTrimSelection } from '@/pages/canvas/components/tools/media-trim-selection'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useTrimPreview } from '@/pages/canvas/hooks/use-media-trim-preview'
import { useMediaEditTool } from '@/pages/canvas/hooks/use-media-edit-tool'
import { useAudioWaveform } from '@/hooks/use-audio-waveform'
import { encodeAudioWAV } from '@/pages/canvas/editor/audio/processing'
import { formatVideoTime } from '@/lib/media/video/frame'
import { AudioWaveform } from './waveform'

export default function AudioTrimWorkspace(props: ToolWorkspaceProps) {
  const [audio, setAudio] = useState<HTMLAudioElement | null>(null)
  useEffect(() => {
    setAudio(
      document.querySelector<HTMLAudioElement>(
        `audio[data-audio-node-id="${CSS.escape(props.nodeId)}"]`,
      ),
    )
  }, [props.nodeId])
  return audio ? <AudioTrimPanel {...props} audio={audio} /> : null
}

function AudioTrimPanel(props: ToolWorkspaceProps & { audio: HTMLAudioElement }) {
  const tool = useMediaEditTool(props, 'trim-audio'),
    audioRef = useRef(props.audio),
    panelRef = useRef<HTMLElement>(null)
  const [length, setLength] = useState('')
  const [loop, setLoop] = useState(true)
  const preview = useTrimPreview(audioRef, loop)
  const waveform = useAudioWaveform(tool.asset, preview.duration, !tool.invalid)
  useImageWorkspaceFit(props.nodeId, panelRef)
  const disabled =
    tool.busy || tool.operation.frozen || tool.invalid || preview.error || !waveform?.buffer
  const confirm = () =>
    tool.run(async (signal) => {
      signal.throwIfAborted()
      if (!waveform?.buffer) throw new Error('音频尚未读取')
      return [
        {
          kind: 'audio',
          label: '裁剪',
          blob: encodeAudioWAV(waveform.buffer, preview.range, length ? Number(length) : undefined),
        },
      ]
    })
  return (
    <InlineImageTool
      label="音频裁剪"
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
          ref={panelRef}
          data-canvas-controls
          className="nodrag nopan nowheel pointer-events-auto w-[min(480px,calc(100vw-24px))] rounded-xl border border-line bg-surface p-3 text-sm shadow-panel"
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1">
              <IconButton
                aria-label="关闭音频裁剪"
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
              <input
                type="number"
                className="h-8 w-24 rounded-control bg-field px-2 text-sm"
                min={0.1}
                step={0.1}
                max={600}
                aria-label="导出秒数，超出选区时循环"
                title="短于选区则截取，长于选区则循环"
                placeholder="导出秒数"
                value={length}
                onChange={(e) => setLength(e.target.value)}
              />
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
                {tool.busy ? '处理中…' : tool.operation.frozen ? '重试保存' : '裁剪'}
              </Button>
            </div>
          </div>
          <div className="relative mx-2 h-16 rounded-lg bg-black/40">
            {waveform?.peaks ? (
              <AudioWaveform peaks={waveform.peaks} />
            ) : (
              !waveform?.error &&
              !preview.error && (
                <div role="status" className="flex h-full items-center justify-center text-soft">
                  <Spinner aria-label="读取波形" />
                </div>
              )
            )}
            {preview.duration > 0 && (
              <MediaTrimSelection
                range={preview.range}
                duration={preview.duration}
                snap={false}
                disabled={!!disabled}
                onChange={preview.changeRange}
                onDragStart={preview.beginDrag}
                onDragEnd={preview.endDrag}
              />
            )}
          </div>
          {(tool.error || waveform?.error || preview.error) && (
            <FormError>{tool.error || waveform?.error || '音频无法读取，请重新上传'}</FormError>
          )}
        </section>
      </NodeToolbar>
    </InlineImageTool>
  )
}
