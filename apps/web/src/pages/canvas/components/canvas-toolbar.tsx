import { MediaLibrary } from './media-library'
import type { ReactNode, RefObject } from 'react'
import { Plus, Undo2, Redo2 } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { ImageGenerationHistory } from './nodes/image/history'
import { NavigationToolPicker, type NavigationTool } from './navigation-tool'

export function CanvasToolbar({
  agentControl,
  addTrigger,
  menuOpen,
  writable,
  canUndo,
  canRedo,
  mod,
  navigationTool,
  changeNavigationTool,
  openToolbarMenu,
  leaveAddMenu,
  execute,
}: {
  agentControl?: ReactNode
  addTrigger: RefObject<HTMLButtonElement | null>
  menuOpen: boolean
  writable: boolean
  canUndo: boolean
  canRedo: boolean
  mod: string
  navigationTool: NavigationTool
  changeNavigationTool: (tool: NavigationTool) => void
  openToolbarMenu: (keyboard?: boolean) => void
  leaveAddMenu: () => void
  execute: (id: string) => void
}) {
  return (
    <div
      data-canvas-controls
      data-canvas-agent-dock-obstacle
      role="group"
      aria-label="画布工具"
      className="absolute bottom-6 left-1/2 flex -translate-x-1/2 items-center gap-2"
    >
      <div className="flex h-10 items-center gap-1 rounded-[var(--radius-navigation)] border border-border bg-surface-dim px-1 canvas-dock">
        <IconButton
          ref={addTrigger}
          tooltipDisabled={menuOpen}
          aria-label="添加节点"
          aria-haspopup="menu"
          aria-expanded={menuOpen}
          disabled={!writable}
          title="添加节点"
          className="size-8 rounded-[var(--radius-control)] bg-primary text-primary-foreground hover:bg-primary-hover hover:text-primary-foreground active:bg-primary-active disabled:bg-secondary disabled:text-muted-foreground disabled:opacity-100"
          onPointerEnter={(event) => {
            if (event.pointerType !== 'touch') openToolbarMenu()
          }}
          onPointerLeave={leaveAddMenu}
          onFocus={(event) => {
            if (event.currentTarget.matches(':focus-visible')) openToolbarMenu(true)
          }}
          onBlur={(event) => {
            if (
              !(
                event.relatedTarget instanceof Element &&
                event.relatedTarget.closest('.canvas-context-menu')
              )
            )
              leaveAddMenu()
          }}
          onClick={() => openToolbarMenu(true)}
        >
          <Plus size={14} />
        </IconButton>
        <NavigationToolPicker value={navigationTool} onChange={changeNavigationTool} />
        <div aria-hidden="true" className="mx-1 h-4 w-px bg-contrast/10" />
        <IconButton
          aria-label="撤销"
          title={`撤销 ${mod}Z`}
          className="size-8 rounded-[var(--radius-control)]"
          disabled={!writable || !canUndo}
          onClick={() => execute('undo')}
        >
          <Undo2 size={14} />
        </IconButton>
        <IconButton
          aria-label="重做"
          title={`重做 ⇧${mod}Z`}
          className="size-8 rounded-[var(--radius-control)]"
          disabled={!writable || !canRedo}
          onClick={() => execute('redo')}
        >
          <Redo2 size={14} />
        </IconButton>
        <MediaLibrary />
        <ImageGenerationHistory />
      </div>
      {agentControl}
    </div>
  )
}
