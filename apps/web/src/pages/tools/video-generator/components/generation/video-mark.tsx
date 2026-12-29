import { useRef, useState } from 'react'
import type { VideoMark } from '@/lib/video-tool/workflows'
import type { VideoAsset } from '@/types/video-tool'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
export function VideoMarkPicker({
  asset,
  mark,
  onMark,
  disabled,
}: {
  asset: VideoAsset
  mark?: VideoMark
  onMark: (mark: VideoMark) => void
  disabled: boolean
}) {
  const player = useRef<HTMLVideoElement>(null)
  const [time, setTime] = useState(0)
  function select(x: number, y: number) {
    const el = player.current
    if (!el || disabled) return
    el.pause()
    onMark({ x, y, time: el.currentTime })
  }
  return (
    <section aria-label="画面标记" className="space-y-2">
      <span>画面标记</span>
      <div className="relative mx-auto w-fit max-w-full overflow-hidden rounded-2xl bg-black">
        <video
          ref={player}
          src={asset.url}
          aria-label="选择编辑帧"
          playsInline
          muted
          preload="auto"
          className="max-h-64 max-w-full"
          onTimeUpdate={(e) => setTime(e.currentTarget.currentTime)}
        />
        <button
          type="button"
          aria-label="标记画面位置"
          disabled={disabled}
          className="absolute inset-0 cursor-crosshair"
          onClick={(e) => {
            const rect = e.currentTarget.getBoundingClientRect()
            select(
              e.detail ? Math.round(((e.clientX - rect.left) / rect.width) * 100) : 50,
              e.detail ? Math.round(((e.clientY - rect.top) / rect.height) * 100) : 50,
            )
          }}
        >
          {mark && Math.abs(mark.time - time) < 0.15 && (
            <span
              className="pointer-events-none absolute size-3 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-media-guide"
              style={{ left: mark.x + '%', top: mark.y + '%' }}
            />
          )}
        </button>
      </div>
      <label className="flex items-center gap-2">
        时间
        <input
          type="range"
          min={0}
          max={Math.max(0, (asset.durationMs ?? 0) / 1000 - 0.04)}
          step={0.01}
          disabled={disabled}
          value={time}
          className="min-h-8 min-w-0 flex-1"
          onChange={(e) => {
            const t = Number(e.target.value)
            if (player.current) player.current.currentTime = t
            setTime(t)
          }}
        />
        {time.toFixed(2)} s
      </label>
      <div className="flex flex-wrap items-center gap-2">
        {(['x', 'y'] as const).map((axis) => (
          <label key={axis}>
            {axis.toUpperCase()} %{' '}
            <input
              aria-label={axis.toUpperCase() + ' 坐标'}
              type="number"
              min={0}
              max={100}
              step={1}
              disabled={disabled}
              className="h-8 w-14 rounded-lg bg-field px-1"
              value={mark?.[axis] ?? 50}
              onChange={(e) => {
                const n = Math.min(100, Math.max(0, Math.round(Number(e.target.value))))
                select(axis === 'x' ? n : (mark?.x ?? 50), axis === 'y' ? n : (mark?.y ?? 50))
              }}
            />
          </label>
        ))}
        <Button
          type="button"
          variant="secondary"
          size="sm"
          disabled={disabled}
          onClick={() => select(mark?.x ?? 50, mark?.y ?? 50)}
        >
          标记此帧
        </Button>
      </div>
    </section>
  )
}
