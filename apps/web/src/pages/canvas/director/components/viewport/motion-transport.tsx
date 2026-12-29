import { Pause, Play, RotateCcw, UserRound } from 'lucide-react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { Slider } from '@/pages/canvas/director/components/slider'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import { normalizeCharacterMotionPath } from '@/pages/canvas/director/utils/character-route'

export function DirectorMotionTransport() {
  const project = useDirectorDeskSessionStore((state) => state.project)
  const selectedObjectId = useDirectorDeskSessionStore((state) => state.selectedObjectId)
  const motionPlaying = useDirectorDeskSessionStore((state) => state.motionPlaying)
  const motionProgress = useDirectorDeskSessionStore((state) => state.motionProgress)
  const setMotionPlaying = useDirectorDeskSessionStore((state) => state.setMotionPlaying)
  const setMotionProgress = useDirectorDeskSessionStore((state) => state.setMotionProgress)
  const setTimelineDuration = useDirectorDeskSessionStore((state) => state.setTimelineDuration)
  const character = project?.objects.find(
    (object) => object.id === selectedObjectId && object.kind === 'character',
  )
  if (!project || !character) return null
  const path = normalizeCharacterMotionPath(character.motionPath, character)
  if (path.keyframes.length < 2) return null
  const duration = project.timelineDuration ?? 6

  const togglePlayback = () => {
    if (!motionPlaying && motionProgress >= 1) {
      setMotionProgress(0)
      setMotionPlaying(true)
      return
    }
    setMotionPlaying(!motionPlaying)
  }

  return (
    <div className="absolute bottom-20 left-1/2 z-20 w-[min(560px,calc(100%-200px))] -translate-x-1/2 rounded-xl border border-border bg-field/95 px-3 py-2 shadow-panel backdrop-blur">
      <div className="flex items-center gap-2">
        <span className="grid size-7 place-items-center rounded-[var(--radius-control)] bg-accent text-contrast/70">
          <UserRound className="size-3.5" />
        </span>
        <span className="max-w-24 truncate text-sm font-medium text-contrast/82">
          {character.name}移动
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8 rounded-full bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active"
          aria-label={motionPlaying ? '暂停路线' : '播放路线'}
          onClick={togglePlayback}
        >
          {motionPlaying ? <Pause className="size-3.5" /> : <Play className="size-3.5" />}
        </Button>
        <div className="flex items-center rounded-[var(--radius-control)] border border-input bg-field px-2 text-foreground focus-within:border-border-strong">
          <Input
            aria-label="路线总时长"
            type="number"
            min={1}
            max={120}
            step={0.5}
            value={duration}
            onChange={(event) => setTimelineDuration(Number(event.currentTarget.value))}
            className="h-8 w-12 border-0 bg-transparent p-0 text-right text-sm text-foreground focus-visible:ring-0"
          />
          <span className="text-sm">秒</span>
        </div>
        <Slider
          aria-label="路线播放进度"
          min={0}
          max={1}
          step={0.001}
          value={[motionProgress]}
          onValueChange={([progress]) => setMotionProgress(progress)}
          className="min-w-0 flex-1"
        />
        <span className="w-12 text-right text-sm text-contrast/45 tabular-nums light:text-muted-foreground">
          {(motionProgress * duration).toFixed(1)}s
        </span>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          className="size-8"
          aria-label="重置路线播放"
          onClick={() => setMotionProgress(0)}
        >
          <RotateCcw className="size-3.5" />
        </Button>
      </div>
      <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-contrast/8">
        <div className="h-full bg-primary" style={{ width: `${motionProgress * 100}%` }} />
      </div>
    </div>
  )
}
