import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { useState } from 'react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useViewport } from '@xyflow/react'
import { LayoutGrid, MapPinned, Magnet, Workflow } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useCanvasZoom } from '@/pages/canvas/hooks/use-canvas-zoom'
import { canvasMaxZoom, canvasMinZoom } from '@/constants/canvas'
import { cn } from '@opengencanvas/ui/lib/utils'

export function CanvasViewControls({
  canArrange,
  arrange,
  minimap,
  toggleMinimap,
  edgesHidden,
  toggleEdges,
  snapToGrid,
  toggleSnap,
  mod,
}: {
  canArrange: boolean
  arrange: () => void
  minimap: boolean
  toggleMinimap: () => void
  edgesHidden: boolean
  toggleEdges: () => void
  snapToGrid: boolean
  toggleSnap: () => void
  mod: string
}) {
  return (
    <div
      data-canvas-controls
      data-canvas-agent-dock-obstacle
      role="group"
      aria-label="画布视图"
      className="absolute bottom-20 left-4 flex h-10 items-center gap-1 rounded-[var(--radius-navigation)] border border-border bg-surface-dim px-1 canvas-dock min-[900px]:bottom-6"
    >
      <IconButton
        aria-label="整理画布"
        className="size-8 rounded-[var(--radius-control)]"
        disabled={!canArrange}
        onClick={arrange}
      >
        <LayoutGrid size={14} />
      </IconButton>
      <IconButton
        aria-label="画布小地图"
        aria-pressed={minimap}
        className={cn(
          'size-8 rounded-[var(--radius-control)]',
          minimap && 'bg-contrast/10 text-foreground',
        )}
        onClick={toggleMinimap}
      >
        <MapPinned size={14} />
      </IconButton>
      <IconButton
        aria-label="隐藏连线"
        aria-pressed={edgesHidden}
        className={cn(
          'size-8 rounded-[var(--radius-control)]',
          edgesHidden && 'bg-contrast/10 text-foreground',
        )}
        onClick={toggleEdges}
      >
        <Workflow size={14} />
      </IconButton>
      <IconButton
        aria-label="网格吸附"
        aria-pressed={snapToGrid}
        className={cn(
          'size-8 rounded-[var(--radius-control)]',
          snapToGrid && 'bg-contrast/10 text-foreground',
        )}
        onClick={toggleSnap}
      >
        <Magnet size={14} />
      </IconButton>
      <div aria-hidden="true" className="mx-1 h-4 w-px bg-contrast/10" />
      <CanvasZoomPicker mod={mod} />
    </div>
  )
}

function CanvasZoomPicker({ mod }: { mod: string }) {
  const { zoom } = useViewport()
  const actions = useCanvasZoom()
  const [open, setOpen] = useState(false)
  const [draft, setDraft] = useState('')
  const [error, setError] = useState('')
  const run = (action: () => unknown) => {
    void action()
    setOpen(false)
  }
  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (next) {
          setDraft(String(Math.round(zoom * 100)))
          setError('')
        }
        setOpen(next)
      }}
    >
      <Popover.Trigger asChild>
        <IconButton
          aria-label="缩放选项"
          tooltipDisabled={open}
          className="h-8 w-auto min-w-12 rounded-[var(--radius-control)] bg-transparent px-2 tabular-nums"
        >
          {Math.round(zoom * 100)}%
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          cornerRadius="menu"
          collisionPadding={12}
          aria-label="缩放选项"
          data-canvas-controls
          className="z-[75] w-48 border border-border bg-popover p-2 text-sm text-foreground canvas-dock-menu"
        >
          <form
            className="m-1"
            onSubmit={(event) => {
              event.preventDefault()
              const percent = Number(draft.trim())
              if (
                !draft.trim() ||
                !Number.isFinite(percent) ||
                percent < canvasMinZoom * 100 ||
                percent > canvasMaxZoom * 100
              ) {
                setError('请输入 10–800 之间的比例')
                return
              }
              run(() => actions.setZoom(percent / 100))
            }}
          >
            <div className="flex h-8 items-center rounded-[var(--radius-control)] bg-accent pr-2 ring-1 ring-inset ring-transparent focus-within:ring-line">
              <Input
                aria-label="缩放比例"
                aria-invalid={!!error}
                aria-describedby={error ? 'canvas-zoom-error' : undefined}
                inputMode="decimal"
                value={draft}
                onChange={(event) => {
                  setDraft(event.target.value)
                  setError('')
                }}
                onFocus={(event) => event.currentTarget.select()}
                className="h-full w-full border-0 bg-transparent py-0 tabular-nums focus-visible:outline-none"
              />
              <span className="text-muted-foreground" aria-hidden="true">
                %
              </span>
            </div>
            {error && (
              <FieldError id="canvas-zoom-error" className="px-2 pt-1">
                {error}
              </FieldError>
            )}
          </form>
          <MenuList pillClassName="rounded-[var(--radius-control)]">
            {(
              [
                ['放大', `${mod} +`, actions.zoomIn, zoom >= canvasMaxZoom],
                ['缩小', `${mod} −`, actions.zoomOut, zoom <= canvasMinZoom],
                ['适合屏幕', `${mod} 0`, actions.fitView, false],
              ] as const
            ).map(([label, shortcut, action, disabled]) => (
              <Button
                key={label}
                variant="ghost"
                size="sm"
                disabled={disabled}
                className="h-8 w-full justify-between rounded-[var(--radius-control)] px-2"
                onClick={() => run(action)}
              >
                <span>{label}</span>
                <kbd className="rounded border border-border px-1 font-[inherit] text-muted-foreground">
                  {shortcut}
                </kbd>
              </Button>
            ))}
          </MenuList>
          <div className="mx-2 my-1 h-px bg-contrast/10" />
          <MenuList pillClassName="rounded-[var(--radius-control)]">
            {[50, 100, 800].map((percent) => (
              <Button
                key={percent}
                variant="ghost"
                size="sm"
                className="h-8 w-full justify-start rounded-[var(--radius-control)] px-2"
                onClick={() => run(() => actions.setZoom(percent / 100))}
              >
                缩放至{percent}%
              </Button>
            ))}
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
