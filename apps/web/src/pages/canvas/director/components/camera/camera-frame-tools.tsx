import { CircleHelp, X } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@opengencanvas/ui/components/ui/beui/select'

import type {
  DirectorAspectRatio,
  DirectorDeskProject,
  DirectorSceneObject,
} from '@/types/director'
import { useDirectorDeskSessionStore } from '../../store/director-session'
import { directorAspectRatioOptions } from '../../utils/aspect-ratio'
import { canvasMessages } from '@/i18n/messages/canvas'

type Props = {
  camera: DirectorSceneObject
  project: DirectorDeskProject
}

export function DirectorCameraFrameTools({ camera, project }: Props) {
  const copy = canvasMessages.directorDesk.camera
  const setActiveCamera = useDirectorDeskSessionStore((state) => state.setActiveCamera)
  const setAspectRatio = useDirectorDeskSessionStore((state) => state.setAspectRatio)
  const previewCameraEdit = useDirectorDeskSessionStore((state) => state.previewCameraEdit)
  const setViewMode = useDirectorDeskSessionStore((state) => state.setViewMode)
  const fov = camera.fov ?? 50
  const toolbarWidth = 'clamp(min(100cqw, 27rem), var(--frame-width), 100cqw)'
  return (
    <div
      className="pointer-events-none absolute z-20 flex items-center justify-between gap-0.5"
      style={{
        left: `clamp(0px, calc(var(--frame-left) + (var(--frame-width) - ${toolbarWidth}) / 2), calc(100cqw - ${toolbarWidth}))`,
        width: toolbarWidth,
        top: 'max(0.5rem, calc(var(--frame-top) - 2.25rem))',
      }}
    >
      <div className="pointer-events-auto flex min-w-0 items-center gap-0.5 text-xs text-muted-foreground">
        <Select value={camera.id} onValueChange={setActiveCamera}>
          <SelectTrigger
            aria-label={copy.station}
            className="h-7 min-h-7 w-auto max-w-24 min-w-0 border-0 bg-transparent px-1 text-xs shadow-none sm:max-w-40 [&>span:first-child]:truncate"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {project.objects
              .filter((o) => o.kind === 'camera')
              .map((o) => (
                <SelectItem key={o.id} value={o.id}>
                  {o.name}
                </SelectItem>
              ))}
          </SelectContent>
        </Select>
        <Select
          value={project.aspectRatio ?? 'auto'}
          onValueChange={(value) => setAspectRatio(value as DirectorAspectRatio)}
        >
          <SelectTrigger
            aria-label={copy.aspect}
            className="h-7 min-h-7 w-auto shrink-0 border-0 bg-transparent px-1 text-xs whitespace-nowrap shadow-none"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {directorAspectRatioOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Popover.Root>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="sm"
              aria-label={copy.fieldOfView}
              className="h-7 shrink-0 px-1 text-xs whitespace-nowrap tabular-nums"
            >
              FOV {Math.round(fov)}°
            </Button>
          </Popover.Trigger>
          <Popover.Content
            cornerRadius="menu"
            align="start"
            className="w-52 space-y-3 rounded-xl border border-border bg-panel p-3 shadow-panel"
          >
            <div className="flex justify-between text-xs">
              <span>{copy.fieldOfView}</span>
              <span>{Math.round(fov)}°</span>
            </div>
            <input
              type="range"
              className="w-full cursor-pointer accent-current"
              aria-label={copy.fieldOfView}
              min={10}
              max={120}
              value={fov}
              onChange={(e) => previewCameraEdit(camera.id, { fov: e.currentTarget.valueAsNumber })}
            />
          </Popover.Content>
        </Popover.Root>
        <Button
          variant="ghost"
          size="sm"
          className="h-7 shrink-0 px-1 text-xs whitespace-nowrap"
          onClick={() => {
            const desk = useDirectorDeskSessionStore.getState()
            desk.setViewMode('director')
            desk.setActiveCamera(camera.id)
            desk.setCameraPathPickerOpen(true)
          }}
        >
          {copy.path}
        </Button>
        <CameraControlsHelp />
      </div>
      <Button
        size="sm"
        variant="ghost"
        aria-label={copy.exitPreview}
        title={copy.exitPreview}
        className="pointer-events-auto h-7 shrink-0 gap-1 px-1 text-xs text-muted-foreground"
        onClick={() => setViewMode('director')}
      >
        <X className="size-3.5" />
        <span className="hidden sm:inline">{copy.exitPreview}</span>
      </Button>
    </div>
  )
}

export function CameraControlsHelp() {
  const copy = canvasMessages.directorDesk.camera
  return (
    <Popover.Root>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={copy.pilotControls}
          title={copy.pilotControls}
          className="size-7 shrink-0"
        >
          <CircleHelp className="size-3.5" />
        </Button>
      </Popover.Trigger>
      <Popover.Content
        cornerRadius="menu"
        align="start"
        sideOffset={6}
        className="w-60 space-y-2 rounded-xl border border-border bg-panel p-3 text-xs shadow-panel"
      >
        <strong>{copy.pilotControls}</strong>
        {[
          [copy.turn, copy.drag],
          [copy.move, 'W / A / S / D'],
          [copy.height, 'Q / E'],
          [copy.fieldOfView, copy.wheel],
          [copy.exitPreview, 'Esc'],
        ].map(([label, keys]) => (
          <div key={label} className="flex justify-between gap-2">
            <span>{label}</span>
            <kbd>{keys}</kbd>
          </div>
        ))}
      </Popover.Content>
    </Popover.Root>
  )
}
