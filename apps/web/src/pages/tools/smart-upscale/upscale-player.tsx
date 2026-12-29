import { useRef, useState } from 'react'
import { Pause, Play, Volume2, VolumeX } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { formatVideoTime } from '@/lib/media/video/frame'
import type { VideoAsset } from '@/types/video-tool'

export function UpscalePlayer({
  source,
  output,
  onDimensions,
}: {
  source: VideoAsset
  output: string
  onDimensions: (value: { width: number; height: number }) => void
}) {
  const original = useRef<HTMLVideoElement>(null)
  const enhanced = useRef<HTMLVideoElement>(null)
  const [position, setPosition] = useState(0)
  const [duration, setDuration] = useState((source.durationMs ?? 0) / 1000)
  const [split, setSplit] = useState(50)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(false)
  const [error, setError] = useState('')
  function align(force = false) {
    const a = original.current,
      b = enhanced.current
    if (!a || !b || !b.readyState) return
    if (force || Math.abs(a.currentTime - b.currentTime) > 0.07)
      b.currentTime = Math.min(a.currentTime, b.duration)
  }
  function mirrorPlayback() {
    const b = enhanced.current
    if (!b || !original.current || original.current.paused) return
    align()
    void b.play().catch(() => {
      if (original.current && !original.current.paused) original.current.pause()
    })
  }
  return (
    <div className="min-w-0">
      <div className="relative isolate flex h-[min(50dvh,480px)] w-full items-center justify-center overflow-hidden rounded-2xl bg-black has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-selection">
        {/* Source audio has no separate caption file. */}
        {/* oxlint-disable-next-line jsx-a11y/media-has-caption */}
        <video
          ref={original}
          src={source.url}
          playsInline
          preload="auto"
          muted={muted}
          aria-label="原片预览"
          className="absolute inset-0 size-full object-contain"
          onLoadedMetadata={(e) => {
            setDuration(e.currentTarget.duration)
            setError('')
          }}
          onTimeUpdate={(e) => {
            setPosition(e.currentTarget.currentTime)
            align()
          }}
          onSeeking={() => align(true)}
          onSeeked={() => align(true)}
          onPlaying={() => {
            setPlaying(true)
            mirrorPlayback()
          }}
          onWaiting={() => enhanced.current?.pause()}
          onPause={() => {
            setPlaying(false)
            enhanced.current?.pause()
            align()
          }}
          onEnded={() => {
            setPlaying(false)
            enhanced.current?.pause()
          }}
          onError={() => setError('原片无法播放')}
        />
        {output && (
          <>
            <video
              ref={enhanced}
              src={output}
              playsInline
              muted
              preload="auto"
              aria-label="超清视频预览"
              onLoadedMetadata={(e) =>
                onDimensions({
                  width: e.currentTarget.videoWidth,
                  height: e.currentTarget.videoHeight,
                })
              }
              className="pointer-events-none absolute inset-0 size-full object-contain"
              style={{ clipPath: 'inset(0 0 0 ' + split + '%)' }}
              onLoadedData={() => {
                align(true)
                mirrorPlayback()
              }}
              onError={() => setError('超清视频无法播放')}
            />
            <span className="pointer-events-none absolute top-3 left-3 rounded-md bg-black/65 px-2 py-1 text-white">
              原片
            </span>
            <span className="pointer-events-none absolute top-3 right-3 rounded-md bg-black/65 px-2 py-1 text-white">
              超清
            </span>
            <div
              className="pointer-events-none absolute inset-y-0 w-px bg-white shadow"
              style={{ left: split + '%' }}
            >
              <span className="absolute top-1/2 left-1/2 h-10 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white shadow" />
            </div>
            <input
              type="range"
              min={0}
              max={100}
              value={split}
              aria-label="原片与超清对比"
              aria-valuetext={'原片占 ' + split + '%'}
              onChange={(e) => setSplit(Number(e.target.value))}
              className="absolute inset-0 size-full cursor-ew-resize opacity-0 focus-visible:outline-2"
            />
          </>
        )}
      </div>
      <div className="mt-1 flex items-center gap-2 text-muted-foreground">
        <IconButton
          aria-label={playing ? '暂停视频' : '播放视频'}
          onClick={() => {
            const a = original.current
            if (!a) return
            if (!a.paused) a.pause()
            else void a.play().catch(() => setError('视频播放失败'))
          }}
        >
          {playing ? <Pause /> : <Play />}
        </IconButton>
        <span className="tabular-nums">{formatVideoTime(position)}</span>
        <input
          type="range"
          aria-label="播放进度"
          min={0}
          max={duration || 0}
          step=".01"
          value={position}
          onChange={(e) => {
            if (original.current) {
              original.current.currentTime = Number(e.target.value)
              setPosition(Number(e.target.value))
              align(true)
            }
          }}
          className="h-8 min-w-0 flex-1 accent-foreground"
        />
        <span className="tabular-nums">{formatVideoTime(duration)}</span>
        <IconButton aria-label={muted ? '开启声音' : '静音'} onClick={() => setMuted((v) => !v)}>
          {muted ? <VolumeX /> : <Volume2 />}
        </IconButton>
      </div>
      <FormError>{error}</FormError>
    </div>
  )
}
