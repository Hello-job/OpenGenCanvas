import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react'
import {
  createLucideIcon,
  FolderClosed,
  PanelLeftClose,
  PanelLeftOpen,
  Settings2,
  Type,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip as TooltipLabel } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useI18n } from '../../video-editor-context'

const sparkle = {
  d: 'M20 15c.5 2.8 1.3 3.6 4 4-2.7.5-3.5 1.3-4 4-.5-2.7-1.3-3.5-4-4 2.7-.4 3.5-1.2 4-4Z',
  fill: 'currentColor',
  strokeWidth: '1',
  key: 'sparkle',
}
const Captions = createLucideIcon('ClipCaptions', [
  [
    'path',
    {
      d: 'M13 21H4a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3h16a3 3 0 0 1 3 3v6M8 9h8m-8 5h5',
      key: 'caption',
    },
  ],
  ['path', sparkle],
])
const AudioLines = createLucideIcon('ClipAudio', [
  ['path', { d: 'M3 10v5m4.5-12v18M12 8v9m4.5-12v8M21 9v3', key: 'audio' }],
  ['path', sparkle],
])
export const TransitionIcon = createLucideIcon('ClipTransition', [
  ['rect', { x: '3', y: '3', width: '18', height: '18', rx: '2', key: 'frame' }],
  ['path', { d: 'M12 3v18', key: 'split' }],
  [
    'path',
    {
      d: 'm5.5 8 5 4-5 4zm13 0-5 4 5 4z',
      fill: 'currentColor',
      stroke: 'none',
      key: 'join',
    },
  ],
])
const ColorIcon = createLucideIcon('ClipColor', [
  ['circle', { cx: '12', cy: '7', r: '6', key: 'top' }],
  ['circle', { cx: '7.5', cy: '15', r: '6', key: 'left' }],
  ['circle', { cx: '16.5', cy: '15', r: '6', key: 'right' }],
])

const workspaceTools = [
  { id: 'media', label: 'editMedia', icon: FolderClosed },
  { id: 'subtitles', label: 'subtitles', icon: Captions },
  { id: 'music', label: 'music', icon: AudioLines },
  { id: 'transitions', label: 'transition', icon: TransitionIcon },
  { id: 'color', label: 'clipColor', icon: ColorIcon },
  { id: 'text', label: 'text', icon: Type },
  { id: 'properties', label: 'clipInspector', icon: Settings2 },
] as const

export type EditWorkspaceTool = (typeof workspaceTools)[number]['id']

const railWidth = 57

export function EditWorkspace({
  active,
  onSelect,
  onToggleSidebar,
  sidebar,
  preview,
  mediaPreview,
  previewControls,
  canColor,
  hasMusic = false,
}: {
  active: EditWorkspaceTool | null
  onSelect: (tool: EditWorkspaceTool) => void
  onToggleSidebar: () => void
  sidebar: ReactNode
  preview: ReactNode
  mediaPreview?: ReactNode
  previewControls?: ReactNode
  canColor: boolean
  hasMusic?: boolean
}) {
  const { t } = useI18n()
  const sidebarId = useId()
  const SidebarIcon = active ? PanelLeftClose : PanelLeftOpen
  const shell = useRef<HTMLDivElement>(null)
  const [{ minWidth, maxWidth }, setBounds] = useState({
    minWidth: 363,
    maxWidth: 363,
  })
  const [preferred, setWidth] = useState<number>()
  const width = Math.min(maxWidth, Math.max(minWidth, preferred ?? minWidth))
  useLayoutEffect(() => {
    const node = shell.current!
    const update = () => {
      const minWidth = Math.max(300, Math.min(window.innerWidth * 0.32, 420)) - railWidth
      const maxWidth = Math.max(minWidth, (node.clientWidth - railWidth) * 0.6)
      setBounds({ minWidth, maxWidth })
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(node)
    window.addEventListener('resize', update)
    return () => {
      observer.disconnect()
      window.removeEventListener('resize', update)
    }
  }, [])
  const start = useRef({ x: 0, width: minWidth })
  const sidebarRef = useRef<HTMLElement>(null)
  const resize = (next: number) => setWidth(Math.max(minWidth, Math.min(maxWidth, next)))
  return (
    <div
      ref={shell}
      className="@container mx-1 flex min-h-0 flex-1 overflow-hidden rounded-t-content border border-b-0 border-border bg-surface"
    >
      <div className="flex min-h-0 min-w-0 flex-1 flex-col @3xl:flex-row">
        <div
          role="group"
          aria-label={t('videoEditor.editTools')}
          data-video-editor-controls
          className="flex shrink-0 items-center justify-evenly gap-1 overflow-auto border-b border-border bg-[color-mix(in_srgb,var(--color-surface)_70%,var(--color-background))] px-1 py-1 @3xl:w-[57px] @3xl:flex-col @3xl:justify-start @3xl:gap-3 @3xl:border-r @3xl:border-b-0 @3xl:py-2.5"
        >
          <TooltipLabel
            content={t(active ? 'videoEditor.collapseSidebar' : 'videoEditor.expandSidebar')}
            side="right"
          >
            <Button
              variant="ghost"
              size="icon"
              aria-label={t('videoEditor.toolPanel')}
              aria-controls={sidebarId}
              aria-expanded={Boolean(active)}
              onClick={onToggleSidebar}
              className="size-8 shrink-0 text-muted-foreground hover:text-foreground focus-visible:ring-foreground/70 @3xl:size-10"
            >
              <SidebarIcon aria-hidden="true" className="size-4" />
            </Button>
          </TooltipLabel>
          {workspaceTools.map(({ id, label, icon: Icon }) => {
            if (id === 'music' && !hasMusic) return null
            const name = t(`videoEditor.${label}`)
            return (
              <TooltipLabel key={id} content={name} side="right">
                <Button
                  variant="ghost"
                  aria-label={name}
                  aria-pressed={active === id}
                  disabled={id === 'color' && !canColor}
                  onClick={() => onSelect(id)}
                  className={cn(
                    'h-11 min-w-0 flex-1 flex-col gap-1 rounded-control px-1 text-xs leading-tight text-muted-foreground hover:text-foreground focus-visible:ring-foreground/70 @3xl:size-10 @3xl:flex-none',
                    id === 'properties' && '@3xl:mt-auto',
                    active === id && 'bg-secondary text-foreground hover:bg-surface-hover',
                  )}
                >
                  <Icon aria-hidden="true" strokeWidth={1.65} className="size-[18px] shrink-0" />
                  <span className="hidden max-w-full truncate @xs:block @3xl:hidden">{name}</span>
                </Button>
              </TooltipLabel>
            )
          })}
        </div>
        <aside
          id={sidebarId}
          ref={sidebarRef}
          hidden={!active}
          data-video-editor-controls
          aria-label={t('videoEditor.toolPanel')}
          style={{ '--edit-sidebar-width': `${width}px` } as CSSProperties}
          className="flex min-h-0 min-w-0 basis-1/2 flex-col overflow-hidden border-b border-border bg-surface [--ring:var(--color-white)] @3xl:w-(--edit-sidebar-width) @3xl:shrink-0 @3xl:basis-auto @3xl:border-r @3xl:border-b-0"
        >
          {active && sidebar}
        </aside>
        {active && (
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label={t('videoEditor.resizeInspector')}
            aria-valuemin={minWidth}
            aria-valuemax={maxWidth}
            aria-valuenow={width}
            tabIndex={0}
            className="group relative z-10 -mx-1 hidden w-2 shrink-0 cursor-col-resize touch-none items-center justify-center outline-none focus-visible:bg-secondary @3xl:flex"
            onDoubleClick={() => setWidth(undefined)}
            onPointerDown={(event) => {
              if (event.button !== 0) return
              start.current = {
                x: event.clientX,
                width: sidebarRef.current?.offsetWidth ?? width,
              }
              event.currentTarget.setPointerCapture(event.pointerId)
            }}
            onPointerMove={(event) => {
              if (event.currentTarget.hasPointerCapture(event.pointerId))
                resize(start.current.width + event.clientX - start.current.x)
            }}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
              event.preventDefault()
              resize(width + (event.key === 'ArrowLeft' ? -8 : 8))
            }}
          >
            <span
              aria-hidden="true"
              className="h-8 w-px rounded-full bg-transparent group-hover:bg-muted-foreground group-focus-visible:bg-muted-foreground"
            />
          </div>
        )}
        <div className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          <div className="relative flex min-h-0 min-w-0 flex-1">
            {preview}
            {mediaPreview}
          </div>
          {previewControls && (
            <div
              data-video-editor-controls
              className="absolute end-2 bottom-1 flex shrink-0 items-center justify-end gap-1 rounded-control bg-surface/90"
            >
              {previewControls}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
