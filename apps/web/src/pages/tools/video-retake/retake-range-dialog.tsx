import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { useState, useEffect, useRef } from 'react'
import { Pause, Play } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { MediaTrimSelection } from '@/pages/canvas/components/tools/media-trim-selection'
import { createThumbnailStrip } from '@/pages/canvas/editor/video/trim/thumbnails'
import type { MediaTrimRange } from '@/lib/media/trim-range'
import type { VideoAsset } from '@/types/video-tool'
import { MediaToolDialog } from '@/components/platform/media-tool-dialog'

export function RetakeRangeDialog({
  asset,
  range,
  onRange,
  onNext,
  onCancel,
  busy,
  error,
  onDuration,
}: {
  asset: VideoAsset
  range: MediaTrimRange
  onRange: (next: MediaTrimRange) => void
  onNext: () => void
  onCancel: () => void
  onDuration: (ms: number) => void
  busy: boolean
  error: string
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [playing, setPlaying] = useState(false)
  const [frames, setFrames] = useState<string[]>([])
  const [mediaError, setMediaError] = useState('')
  const duration = (asset.durationMs ?? 0) / 1000
  useEffect(() => {
    const controller = new AbortController()
    void createThumbnailStrip(asset.url, controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setFrames(result)
      })
      .catch(() => {})
    return () => controller.abort()
  }, [asset.url])
  function play() {
    const v = player.current
    if (!v) return
    if (v.currentTime < range[0] || v.currentTime >= range[1] - 0.04) v.currentTime = range[0]
    void v.play().catch(() => setMediaError('视频播放失败'))
  }
  const shortSide = Math.min(asset.width, asset.height)
  const longSide = Math.max(asset.width, asset.height)
  const geometryIssue =
    shortSide > 0 && (shortSide < 240 || longSide > 4096 || longSide > 8 * shortSide)
      ? '重拍支持宽高各 240～4096 像素、宽高比在 1:8～8:1 的视频，请重新选择'
      : ''
  const issue =
    geometryIssue ||
    (duration > 0 && duration < 4 ? '原片至少需要 4 秒，请重新选择视频' : mediaError)
  return (
    <MediaToolDialog title="片段截取" close={onCancel} busy={busy}>
      {/* Source assets do not supply a caption track. */}
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
      <video
        ref={player}
        src={asset.url}
        aria-label="截取预览"
        playsInline
        preload="auto"
        className="aspect-video max-h-[52dvh] w-full rounded-xl bg-black object-contain"
        onLoadedMetadata={(e) => {
          const seconds = e.currentTarget.duration
          if (!duration && Number.isFinite(seconds) && seconds > 0)
            onDuration(Math.round(seconds * 1000))
          e.currentTarget.currentTime = range[0]
        }}
        onError={() => setMediaError('原片读取失败，请重新选择视频')}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onTimeUpdate={(e) => {
          if (!e.currentTarget.paused && e.currentTarget.currentTime >= range[1]) {
            e.currentTarget.pause()
            e.currentTarget.currentTime = range[0]
          }
        }}
      />
      {duration >= 4 && (
        <div className="flex items-start gap-3">
          <IconButton
            className="mt-1"
            aria-label={playing ? '暂停选段' : '播放选段'}
            disabled={busy}
            onClick={() => (playing ? player.current?.pause() : play())}
          >
            {playing ? <Pause /> : <Play />}
          </IconButton>
          <div className="min-w-0 flex-1 px-2">
            <div className="relative flex h-12 rounded-lg bg-black">
              <div className="absolute inset-0 flex overflow-hidden rounded-lg">
                {frames.map((src, i) => (
                  <img key={i} src={src} alt="" className="h-full w-1/12 object-cover" />
                ))}
              </div>
              <div
                className="pointer-events-none absolute inset-y-0 left-0 bg-black/65"
                style={{ width: (range[0] / duration) * 100 + '%' }}
              />
              <div
                className="pointer-events-none absolute inset-y-0 right-0 bg-black/65"
                style={{ width: (1 - range[1] / duration) * 100 + '%' }}
              />
              <MediaTrimSelection
                range={range}
                duration={duration}
                snap={false}
                limits={{ min: 4, max: 10 }}
                disabled={busy}
                onDragStart={() => player.current?.pause()}
                onDragEnd={() => {
                  if (player.current) player.current.currentTime = range[0]
                  play()
                }}
                onChange={(next, end) => {
                  const point = next.map((n) => Math.round(n * 1000) / 1000) as MediaTrimRange
                  onRange(point)
                  if (player.current) player.current.currentTime = point[end ? 1 : 0]
                }}
              />
            </div>
            <div className="mt-1 flex justify-between text-muted-foreground tabular-nums">
              <span>{range[0].toFixed(1)}s</span>
              <span>{range[1].toFixed(1)}s</span>
            </div>
          </div>
        </div>
      )}
      <FormError>{issue || error}</FormError>
      <div className="flex items-center gap-2 border-t border-border pt-3">
        <span className="mr-auto text-muted-foreground">
          {duration >= 4 ? '剪裁时长在 4～' + Math.min(10, duration) + 's' : ''}
        </span>
        <Button variant="secondary" disabled={busy} onClick={onCancel}>
          取消
        </Button>
        <Button disabled={busy || duration < 4 || !!issue} onClick={onNext}>
          {busy && <Spinner aria-hidden />}下一步
        </Button>
      </div>
    </MediaToolDialog>
  )
}
