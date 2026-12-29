import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { Pause, Play, SkipBack, SkipForward } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { MediaAsset } from '@/types/media'

const t = canvasMessages.nodeHistory

function formatTime(seconds: number) {
  const total = Math.max(0, Math.floor(seconds))
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`
}

export function HistoryAudio({
  asset,
  label,
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
}: {
  asset: MediaAsset
  label: string
  hasPrevious: boolean
  hasNext: boolean
  onPrevious: () => void
  onNext: () => void
}) {
  const audioRef = useRef<HTMLAudioElement>(null)
  const [playing, setPlaying] = useState(false)
  const [failed, setFailed] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)

  function syncDuration() {
    const value = audioRef.current?.duration ?? 0
    setDuration(Number.isFinite(value) && value > 0 ? value : 0)
  }

  useEffect(() => {
    const audio = audioRef.current
    return () => audio?.pause()
  }, [])

  async function togglePlayback() {
    const audio = audioRef.current
    if (!audio) return
    if (!audio.paused) {
      audio.pause()
      return
    }
    setFailed(false)
    try {
      await audio.play()
    } catch {
      setFailed(true)
    }
  }

  return (
    // oxlint-disable-next-line jsx-a11y/no-noninteractive-element-interactions -- The player owns its keyboard events instead of forwarding them to the canvas.
    <div
      role="group"
      aria-label={label}
      className="flex shrink-0 flex-col items-center justify-center gap-4 px-4 py-4 text-foreground"
      onPointerDown={(event) => event.stopPropagation()}
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="flex w-full max-w-xl items-center gap-4 text-sm text-soft tabular-nums">
        <span className="min-w-12 text-center">{formatTime(currentTime)}</span>
        <input
          type="range"
          min={0}
          max={duration || 1}
          step={0.1}
          value={Math.min(currentTime, duration)}
          disabled={duration === 0 || failed}
          aria-label={t.audioSeek}
          aria-valuetext={`${formatTime(currentTime)} / ${formatTime(duration)}`}
          style={
            {
              '--audio-progress': `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%`,
            } as CSSProperties
          }
          className="h-6 min-w-0 flex-1 cursor-pointer appearance-none bg-transparent focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-foreground disabled:cursor-default disabled:opacity-40 [&::-moz-range-thumb]:h-4 [&::-moz-range-thumb]:w-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-foreground [&::-moz-range-track]:h-1 [&::-moz-range-track]:rounded-full [&::-moz-range-track]:[background:linear-gradient(to_right,var(--accent)_var(--audio-progress),var(--border-strong)_var(--audio-progress))] [&::-webkit-slider-runnable-track]:h-1 [&::-webkit-slider-runnable-track]:rounded-full [&::-webkit-slider-runnable-track]:[background:linear-gradient(to_right,var(--accent)_var(--audio-progress),var(--border-strong)_var(--audio-progress))] [&::-webkit-slider-thumb]:-mt-1.5 [&::-webkit-slider-thumb]:h-4 [&::-webkit-slider-thumb]:w-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-foreground"
          onChange={(event) => {
            const audio = audioRef.current
            if (!audio || duration === 0) return
            const time = Number(event.currentTarget.value)
            audio.currentTime = time
            setCurrentTime(time)
          }}
        />
        <span className="min-w-12 text-center">{formatTime(duration)}</span>
      </div>
      <div className="flex items-center justify-center gap-8">
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 rounded-full"
          disabled={!hasPrevious}
          onClick={onPrevious}
          aria-label={t.previous}
        >
          <SkipBack className="h-6 w-6 fill-current" aria-hidden />
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-16 w-16 rounded-full bg-foreground text-background hover:bg-soft hover:text-background active:bg-muted-foreground"
          onClick={() => void togglePlayback()}
          aria-label={playing ? t.pause : t.play}
        >
          {playing ? (
            <Pause className="h-6 w-6 fill-current" aria-hidden />
          ) : (
            <Play className="h-6 w-6 fill-current" aria-hidden />
          )}
        </Button>
        <Button
          variant="ghost"
          size="icon"
          className="h-11 w-11 rounded-full"
          disabled={!hasNext}
          onClick={onNext}
          aria-label={t.next}
        >
          <SkipForward className="h-6 w-6 fill-current" aria-hidden />
        </Button>
      </div>
      {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Generated audio has no supplied transcript. */}
      <audio
        ref={audioRef}
        src={asset.url}
        preload="metadata"
        className="hidden"
        aria-label={label}
        onLoadedMetadata={syncDuration}
        onDurationChange={syncDuration}
        onTimeUpdate={() => setCurrentTime(audioRef.current?.currentTime ?? 0)}
        onPlay={() => setPlaying(true)}
        onPause={() => setPlaying(false)}
        onEnded={() => setPlaying(false)}
        onError={() => setFailed(true)}
      />
      {failed ? (
        <span role="alert" className="text-sm text-destructive">
          {t.mediaError}
        </span>
      ) : null}
    </div>
  )
}
