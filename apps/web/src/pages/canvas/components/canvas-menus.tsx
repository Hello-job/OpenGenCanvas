import type { RefObject } from 'react'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { ToolContext } from '@/pages/canvas/editor/tool-registry'
import { CanvasMenu, MenuItem, type MenuPosition } from './context-menu'
import { ToolMenu } from './tools/tool-menu'
import { AddNodeMenu, type AddNode } from './add-node-menu'

export function CanvasMenus({
  menu,
  team = false,
  writable,
  mod,
  close,
  keepAddMenu,
  leaveAddMenu,
  addTrigger,
  showAddMenu,
  toolContext,
  executeTool,
  add,
  upload,
}: {
  menu: MenuPosition
  team?: boolean
  writable: boolean
  mod: string
  close: () => void
  keepAddMenu: () => void
  leaveAddMenu: () => void
  addTrigger: RefObject<HTMLButtonElement | null>
  showAddMenu: () => void
  toolContext: (nodeId?: string, edgeId?: string) => ToolContext
  executeTool: (id: string, nodeId?: string, edgeId?: string) => void
  add: AddNode
  upload: () => void
}) {
  return (
    <CanvasMenu
      key={`${menu.kind}:${menu.id ?? ''}:${menu.x}:${menu.y}`}
      menu={menu}
      canvasActions={menu.kind === 'canvas'}
      label={
        menu.kind === 'add'
          ? canvasMessages.addMenu.title
          : menu.kind === 'node'
            ? '节点菜单'
            : menu.kind === 'edge'
              ? '连线菜单'
              : '画布菜单'
      }
      close={close}
      onPointerEnter={keepAddMenu}
      onPointerLeave={() => {
        if (!menu.focusOnOpen) leaveAddMenu()
      }}
      onBlur={(event) => {
        if (
          menu.toolbar &&
          !event.currentTarget.contains(event.relatedTarget as Node) &&
          event.relatedTarget !== addTrigger.current
        )
          leaveAddMenu()
      }}
    >
      {menu.kind === 'canvas' && (
        <>
          <MenuItem compact disabled={!writable} onClick={upload}>
            {canvasMessages.addMenu.upload}
          </MenuItem>
          <MenuItem compact disabled={!writable} onClick={showAddMenu}>
            {canvasMessages.addMenu.title}
          </MenuItem>
          <ToolMenu
            placement="canvas"
            context={toolContext()}
            mod={mod}
            execute={(id) => executeTool(id)}
          />
        </>
      )}
      {menu.kind === 'node' && (
        <>
          <ToolMenu
            placement="node"
            context={toolContext(menu.id)}
            mod={mod}
            execute={(id) => executeTool(id, menu.id)}
          />
        </>
      )}
      {menu.kind === 'edge' && (
        <ToolMenu
          placement="edge"
          context={toolContext(undefined, menu.id)}
          mod={mod}
          execute={(id) => executeTool(id, undefined, menu.id)}
        />
      )}
      {menu.kind === 'add' && (
        <AddNodeMenu
          source={menu.source}
          target={menu.target}
          team={team}
          writable={writable}
          add={add}
          imageEditor={() => executeTool('canvas.add-image-editor')}
          upload={upload}
        />
      )}
    </CanvasMenu>
  )
}
