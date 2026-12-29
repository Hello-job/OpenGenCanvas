import { Alert } from '@opengencanvas/ui/components/ui/alert'
// Playback layout and hover behavior adapted from tamen-web video-player.tsx.
import { useEffect, useRef, useState } from 'react'
import { Play, Pause, Volume2, VolumeX } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { formatVideoTime } from '@/lib/media/video/frame'
import { probeVideoAudioAvailability } from '@/lib/media/video/audio-detection'
import { VideoFrameTrigger } from './frame-trigger'
import { cn } from '@opengencanvas/ui/lib/utils'

export function VideoPlayer({
  src,
  name,
  nodeId,
  selected = false,
  trimming = false,
  controlsVisible = false,
  canCapture = false,
}: {
  src: string
  name: string
  nodeId?: string
  selected?: boolean
  trimming?: boolean
  controlsVisible?: boolean
  canCapture?: boolean
}) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const [paused, setPaused] = useState(true),
    [muted, setMuted] = useState(true)
  const [time, setTime] = useState(0),
    [duration, setDuration] = useState(0),
    [failed, setFailed] = useState(false)
  const [hasAudio, setHasAudio] = useState<boolean | null>(null)
  useEffect(() => {
    setPaused(true)
    setMuted(true)
    setTime(0)
    setDuration(0)
    setFailed(false)
    setHasAudio(null)
  }, [src])
  const audio = (video: HTMLVideoElement) => {
    if (hasAudio === null) setHasAudio(probeVideoAudioAvailability(video))
  }
  return (
    <div
      className="group/video-player relative size-full"
      onPointerEnter={(event) => {
        if (
          event.pointerType === 'mouse' &&
          !selected &&
          !trimming &&
          !window.matchMedia('(prefers-reduced-motion: reduce)').matches &&
          !event.buttons
        )
          void videoRef.current?.play().catch(() => {})
      }}
      onPointerLeave={() => {
        if (!selected && !trimming) videoRef.current?.pause()
      }}
    >
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Uploaded and provider videos have no supplied caption file; playback remains keyboard accessible. */}
      <video
        ref={videoRef}
        data-video-node-id={nodeId}
        data-canvas-selection-body="primary"
        src={src}
        crossOrigin="anonymous"
        playsInline
        muted={muted}
        preload="metadata"
        aria-label={name}
        className="size-full object-contain"
        onLoadedMetadata={(event) => {
          const video = event.currentTarget
          setDuration(Number.isFinite(video.duration) ? video.duration : 0)
          audio(video)
        }}
        onLoadedData={(event) => audio(event.currentTarget)}
        onPlay={(event) => {
          setPaused(false)
          audio(event.currentTarget)
        }}
        onPause={() => setPaused(true)}
        onTimeUpdate={(event) => {
          setTime(event.currentTarget.currentTime)
          audio(event.currentTarget)
        }}
        onEnded={(event) => {
          if (!trimming) {
            event.currentTarget.currentTime = 0
            setTime(0)
            setPaused(true)
          }
        }}
        onVolumeChange={(event) => setMuted(event.currentTarget.muted)}
        onError={() => setFailed(true)}
      />
      {/* oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The group contains accessible buttons and a slider; only stop bubbling to canvas shortcuts and selection. */}
      <div
        role="group"
        aria-label="播放控件"
        onKeyDown={(event) => event.stopPropagation()}
        data-canvas-controls
        className={cn(
          'nodrag nopan absolute inset-x-0 bottom-0 z-20 flex items-center gap-1 bg-gradient-to-t from-black/90 to-transparent px-2 pt-8 pb-2 text-sm text-white transition-opacity duration-150 motion-reduce:transition-none',
          selected || controlsVisible
            ? 'opacity-100'
            : 'opacity-0 group-hover/video-player:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100',
        )}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
      >
        <IconButton
          aria-label={paused ? '播放视频' : '暂停视频'}
          disabled={failed}
          onClick={() => {
            const video = videoRef.current
            if (!video) return
            if (video.paused) void video.play().catch(() => setFailed(true))
            else video.pause()
          }}
        >
          {paused ? <Play /> : <Pause />}
        </IconButton>
        <span className="shrink-0 tabular-nums">{formatVideoTime(time)}</span>
        <input
          type="range"
          min={0}
          max={duration || 0}
          step="any"
          value={Math.min(time, duration || 0)}
          disabled={failed || !duration}
          aria-label="视频进度"
          className="h-8 min-w-0 flex-1 cursor-pointer accent-white"
          onChange={(event) => {
            const video = videoRef.current
            if (video) {
              video.currentTime = Number(event.target.value)
              setTime(video.currentTime)
            }
          }}
        />
        <span className="shrink-0 tabular-nums">{formatVideoTime(duration)}</span>
        <IconButton
          aria-label={hasAudio === false ? '视频无音轨' : muted ? '取消静音' : '静音'}
          disabled={hasAudio === false || failed}
          onClick={() => {
            if (videoRef.current) videoRef.current.muted = !videoRef.current.muted
          }}
        >
          {muted || hasAudio === false ? <VolumeX /> : <Volume2 />}
        </IconButton>
        {nodeId && canCapture && <VideoFrameTrigger nodeId={nodeId} player />}
      </div>
      {failed && (
        <Alert className="absolute inset-0 grid place-items-center bg-black/65 p-3">
          视频无法播放，请检查格式或重新上传
        </Alert>
      )}
    </div>
  )
}
