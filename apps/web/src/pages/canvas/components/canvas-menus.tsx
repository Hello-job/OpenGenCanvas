import { useStore } from 'zustand'
import { useCanvasEditor } from './context'
import { canAddConnected } from '../editor/document'
import type { RefObject } from 'react'
import type { NodeKind } from '@/pages/canvas/editor/document'
import type { ToolContext } from '@/pages/canvas/editor/tool-registry'
import { CanvasMenu, MenuItem, MenuDivider, type MenuPosition } from './context-menu'
import { ToolMenu } from './tools/tool-menu'
import { nodeRegistry } from './nodes/builtins'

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
  add: (type: NodeKind, ai?: boolean, workspace?: 'vector' | 'timeline') => void
  upload: () => void
}) {
  const doc = useStore(useCanvasEditor().document)
  return (
    <CanvasMenu
      key={`${menu.kind}:${menu.id ?? ''}:${menu.x}:${menu.y}`}
      menu={menu}
      label={
        menu.kind === 'add'
          ? '添加节点'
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
          <MenuItem disabled={!writable} onClick={upload}>
            上传
          </MenuItem>
          <MenuItem disabled={!writable} onClick={() => showAddMenu()}>
            添加节点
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
        <>
          {!menu.source && !menu.target && (
            <>
              <MenuItem disabled={!writable} onClick={upload}>
                上传
              </MenuItem>
              <MenuDivider />
            </>
          )}
          <div className="px-2 py-1 text-sm text-muted-foreground">
            {menu.source ? '引用该节点生成' : menu.target ? '添加参考节点' : '添加节点'}
          </div>
          {!menu.source && !menu.target && (
            <MenuItem disabled={!writable} onClick={() => executeTool('canvas.add-image-editor')}>
              图片编辑器
            </MenuItem>
          )}
          {!menu.source && !menu.target && (
            <MenuItem disabled={!writable} onClick={() => add('image', false, 'vector')}>
              SVG 矢量编辑器
            </MenuItem>
          )}
          {!menu.source && !menu.target && (
            <MenuItem disabled={!writable} onClick={() => add('video', false, 'timeline')}>
              视频剪辑器
            </MenuItem>
          )}
          {!team && canAddConnected(doc, 'text', menu.source, menu.target, true) && (
            <MenuItem disabled={!writable} onClick={() => add('text', true)}>
              AI 文本
            </MenuItem>
          )}
          {nodeRegistry.list
            .filter(
              (entry) =>
                canAddConnected(doc, entry.type, menu.source, menu.target) &&
                (!team || !['script', 'director'].includes(entry.type)),
            )
            .map(({ type, Icon, label }) => {
              return (
                <MenuItem disabled={!writable} key={type} onClick={() => add(type)}>
                  <Icon size={14} />
                  {label}
                </MenuItem>
              )
            })}
        </>
      )}
    </CanvasMenu>
  )
}
