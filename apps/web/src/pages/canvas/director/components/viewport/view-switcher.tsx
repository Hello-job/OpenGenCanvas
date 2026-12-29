import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'

const modes = [
  ['director', '导演视角'],
  ['camera', '机位视角'],
  ['plan', '2D 调度'],
] as const

export function DirectorViewSwitcher() {
  const viewMode = useDirectorDeskSessionStore((state) => state.viewMode)
  const setViewMode = useDirectorDeskSessionStore((state) => state.setViewMode)
  return (
    <div
      role="group"
      aria-label="视角模式"
      className="absolute top-12 left-1/2 z-20 flex -translate-x-1/2 rounded-xl bg-panel p-1 shadow-panel md:top-1"
    >
      {modes.map(([mode, label]) => (
        <Button
          key={mode}
          size="sm"
          variant="ghost"
          aria-pressed={viewMode === mode}
          className="min-w-20 whitespace-nowrap aria-pressed:bg-accent aria-pressed:text-foreground md:min-w-24"
          onClick={() => setViewMode(mode)}
        >
          {label}
        </Button>
      ))}
    </div>
  )
}
