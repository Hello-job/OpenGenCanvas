import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { MenuList } from '@openmera/ui/components/ui/beui/menu-list'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import { canGroupSelection } from '@/pages/canvas/editor/groups/membership'
import { selectionGroupTools } from './groups/selection-tools'
import { useGroupDownload } from '../hooks/use-group-download'
import { SelectionCollection } from './selection-collection'
import { useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { useStore } from 'zustand'
import {
  Columns3,
  Copy,
  Grid2X2,
  LayoutGrid,
  Rows3,
  Trash2,
  Clipboard,
  Group,
  ChevronDown,
} from 'lucide-react'
import { useCanvasEditor } from './context'
import { CanvasMenu, MenuItem, type MenuPosition } from './context-menu'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import type { SelectionLayout } from '@/pages/canvas/editor/selection'

export function SelectionToolbar({ execute }: { execute: (tool: string, id?: string) => void }) {
  const editor = useCanvasEditor()
  const ids = useStore(editor.session, (s) => s.selectedIds)
  const writable = useStore(editor.session, (s) => s.writable)
  const canGroup = useStore(editor.document, (s) => canGroupSelection(s.nodes, ids))
  const canGridGroup = useStore(editor.document, (s) => canGroupSelection(s.nodes, ids, true))
  const download = useGroupDownload(editor, ids)
  const [groupMenu, setGroupMenu] = useState(false)
  const [menu, setMenu] = useState<MenuPosition | null>(null)
  if (ids.length < 2) return null
  const arrange = (layout: SelectionLayout) => {
    editor.commands.arrange(ids, layout)
    setMenu(null)
  }
  return (
    <NodeToolbar nodeId={ids} isVisible position={Position.Top} offset={44}>
      <section
        aria-label="多选工具栏"
        data-canvas-controls
        className="nodrag nopan flex min-h-10 max-w-[calc(100vw-24px)] flex-wrap items-center gap-0.5 rounded-[var(--radius-navigation)] border border-border bg-surface px-1 py-0.5 text-sm"
      >
        <Button
          variant="ghost"
          className="h-8 px-2"
          disabled={download.busy}
          onClick={() => void download.download()}
        >
          批量下载
        </Button>
        {download.error && <span role="alert">{download.error}</span>}
        {writable && <SelectionCollection ids={ids} />}
        <Button
          variant="ghost"
          disabled={!writable}
          className="h-8 gap-1.5 rounded-[var(--radius-control)] px-2 text-sm text-foreground disabled:text-muted-foreground"
          onClick={(event) => {
            const rect = event.currentTarget.getBoundingClientRect()
            setMenu({ x: rect.left, y: rect.top - 132, kind: 'canvas' })
          }}
        >
          <LayoutGrid className="size-3.5" />
          排列
        </Button>
        <Button
          variant="ghost"
          size="sm"
          className="gap-1.5 rounded-[var(--radius-control)] px-2 text-foreground disabled:text-muted-foreground"
          disabled={!writable}
          aria-label="创建选中节点副本"
          onClick={() => execute('duplicate', ids[0])}
        >
          <Copy className="size-3.5" />
          创建副本
        </Button>
        <span className="mx-1 h-4 w-px bg-contrast/15" />
        <Popover.Root open={groupMenu} onOpenChange={setGroupMenu}>
          <Popover.Trigger asChild>
            <Button
              variant="ghost"
              size="sm"
              className="gap-1.5 rounded-[var(--radius-control)] px-2 text-foreground disabled:text-muted-foreground aria-expanded:bg-contrast/10"
              disabled={!writable}
            >
              <Group className="size-3.5" />
              打组
              <ChevronDown className="size-3.5" />
            </Button>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              side="bottom"
              align="start"
              sideOffset={6}
              cornerRadius={24}
              collisionPadding={12}
              aria-label="打组方式"
              data-canvas-controls
              className="z-[1200] flex w-40 flex-col rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm"
            >
              <MenuList pillClassName="rounded-[var(--radius-control)]">
                {selectionGroupTools.map((tool, index) => (
                  <Tooltip
                    key={tool.id}
                    content={
                      !(index === 0 ? canGroup : canGridGroup)
                        ? index === 0
                          ? '请选择至少两个未分组节点'
                          : '请选择 2–25 个未分组图片节点'
                        : null
                    }
                  >
                    <span className="block">
                      <Button
                        variant="ghost"
                        size="sm"
                        className="w-full justify-start gap-2 rounded-[var(--radius-control)] px-2 text-foreground disabled:text-muted-foreground"
                        disabled={!writable || !(index === 0 ? canGroup : canGridGroup)}
                        onClick={() => {
                          execute(tool.id, ids[0])
                          setGroupMenu(false)
                        }}
                      >
                        {index === 0 ? (
                          <Group className="size-3.5" />
                        ) : (
                          <Grid2X2 className="size-3.5" />
                        )}
                        {index === 0 ? '普通分组' : '分镜组'}
                      </Button>
                    </span>
                  </Tooltip>
                ))}
              </MenuList>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <span className="mx-1 h-4 w-px bg-contrast/15" />
        <IconButton
          aria-label="复制选中节点"
          className="size-8 rounded-[var(--radius-control)]"
          onClick={() => execute('copy', ids[0])}
        >
          <Clipboard />
        </IconButton>
        <IconButton
          aria-label="删除选中节点"
          className="size-8 rounded-[var(--radius-control)]"
          disabled={!writable}
          onClick={() => execute('delete', ids[0])}
        >
          <Trash2 />
        </IconButton>
      </section>
      {menu && (
        <CanvasMenu menu={menu} label="排列节点" close={() => setMenu(null)}>
          <MenuItem onClick={() => arrange('grid')}>
            <Grid2X2 className="size-3.5" />
            宫格排列
          </MenuItem>
          <MenuItem onClick={() => arrange('horizontal')}>
            <Columns3 className="size-3.5" />
            横向排列
          </MenuItem>
          <MenuItem onClick={() => arrange('vertical')}>
            <Rows3 className="size-3.5" />
            纵向排列
          </MenuItem>
        </CanvasMenu>
      )}
    </NodeToolbar>
  )
}
