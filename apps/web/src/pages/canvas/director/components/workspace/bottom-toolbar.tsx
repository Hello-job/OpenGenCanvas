import { Eye, PanelBottom, Spline } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Switch } from '@opengencanvas/ui/components/ui/beui/switch'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { DirectorAspectRatioMenu } from '@/pages/canvas/director/components/export/aspect-ratio-menu'
import { DirectorTransformModeMenu } from '@/pages/canvas/director/components/workspace/transform-mode-menu'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

export function DirectorBottomToolbar({
  editing,
  paths,
  onTogglePaths,
}: {
  editing: boolean
  paths: boolean
  onTogglePaths: () => void
}) {
  const scene = session((s) => s.project?.scene)
  const open = session((s) => s.timelineOpen)
  return (
    <div className="flex items-center rounded-xl border border-border bg-panel p-1 shadow-panel">
      {editing && (
        <>
          <Popover.Root>
            <Popover.Trigger asChild>
              <Button size="icon" variant="ghost" aria-label="显示设置" title="显示设置">
                <Eye className="size-3.5" />
              </Button>
            </Popover.Trigger>
            <Popover.Content
              cornerRadius="menu"
              side="top"
              sideOffset={8}
              className="z-40 w-48 space-y-2 rounded-xl border border-border bg-panel p-3 shadow-panel"
            >
              {scene &&
                (
                  [
                    ['gridVisible', '网格'],
                    ['cameraRigsVisible', '机位模型'],
                    ['labelsVisible', '对象名称'],
                    ['groundVisible', '地面'],
                  ] as const
                ).map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2">
                    {label}
                    <Switch
                      checked={!!scene[key]}
                      onCheckedChange={(value) => session.getState().updateScene({ [key]: value })}
                    />
                  </label>
                ))}
              <div className="flex items-center justify-between">
                画面比例
                <DirectorAspectRatioMenu />
              </div>
            </Popover.Content>
          </Popover.Root>
          <DirectorTransformModeMenu />
          <Button
            size="icon"
            variant="ghost"
            aria-label="轨迹"
            title="轨迹"
            aria-pressed={paths}
            className="aria-pressed:bg-accent"
            onClick={onTogglePaths}
          >
            <Spline className="size-3.5" />
          </Button>
        </>
      )}
      <Button
        size="icon"
        variant="ghost"
        aria-label={open ? '收起时间轴' : '展开时间轴'}
        title="时间轴"
        aria-expanded={open}
        className="aria-expanded:bg-accent"
        onClick={() => session.getState().setTimelineOpen(!open)}
      >
        <PanelBottom className="size-3.5" />
      </Button>
    </div>
  )
}
