import { StoryMediaActions } from '../../node-media-actions'
import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { ToolWorkspaceTrigger } from '@/pages/canvas/components/tools/workspace-trigger'
import { memo, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Handle, Position, NodeToolbar } from '@xyflow/react'
import { Plus, MoreHorizontal } from 'lucide-react'
import { ImageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import {
  useToolWorkspace,
  useInlineImageToolActive,
} from '@/pages/canvas/components/tools/workspace-context'
import { useStoryboardDrag } from '@/pages/canvas/hooks/use-storyboard-drag'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { ImageTaskStatus } from '@/pages/canvas/components/nodes/image/task-status'
import { memberIds } from '@/pages/canvas/editor/groups/membership'

const panelClass =
  'z-[1100] flex max-h-80 w-52 flex-col overflow-y-auto rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm shadow-panel'
const actionClass = 'h-9 shrink-0 justify-start rounded-lg px-3 text-sm'
export function EmptyStoryCell({ groupId, slot }: { groupId: string; slot: number }) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(groupId)
  const [open, setOpen] = useState(false),
    [error, setError] = useState('')
  const images = useStore(
    editor.document,
    useShallow((s) => {
      if (!open) return []
      const claimed = new Set(s.nodes.flatMap(memberIds))
      return s.nodes.filter((n) => n.type === 'image' && !claimed.has(n.id))
    }),
  )
  const drag = useStoryboardDrag(groupId, slot, writable)
  const add = (id?: string) => {
    try {
      editor.commands.assignStorySlot(groupId, slot, id)
      setOpen(false)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加失败')
    }
  }
  return (
    <div
      className="nodrag nopan grid size-full place-items-center"
      onDragOver={drag.onDragOver}
      onDrop={drag.onDrop}
    >
      <Popover.Root open={open} onOpenChange={setOpen}>
        <Popover.Trigger asChild>
          <IconButton disabled={!writable} aria-label={`添加分镜 ${slot + 1}`}>
            <Plus />
          </IconButton>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content side="right" sideOffset={8} className={panelClass}>
            <MenuList>
              <Button variant="ghost" className={actionClass} onClick={() => add()}>
                新建图片节点
              </Button>
              <StoryMediaActions group={groupId} slot={slot} close={() => setOpen(false)} />
              {images.map((node) => (
                <Button
                  key={node.id}
                  variant="ghost"
                  className={actionClass}
                  onClick={() => add(node.id)}
                >
                  {node.name}
                </Button>
              ))}
            </MenuList>
            {error && <Alert className="p-2 text-error">{error}</Alert>}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </div>
  )
}
export const StoryboardCell = memo(function StoryboardCell({
  data,
  node,
  definition,
}: NodeViewProps) {
  const editor = useCanvasEditor(),
    openWorkspace = useToolWorkspace(),
    writable = useCanvasNodeWritable(node.id)
  const inlineGrid = useInlineImageToolActive(node.id)
  const selected = useStore(editor.session, (s) => s.selectedId === node.id)
  const editing = selected && !inlineGrid
  const Editor = definition.Editor
  const grid = useStore(
    editor.document,
    (s) => s.nodes.find((n) => n.id === data.groupId)?.data.storyboard,
  )
  const slot = data.slot ?? 0,
    groupId = data.groupId!
  const drag = useStoryboardDrag(groupId, slot, writable)
  const [open, setOpen] = useState(false)
  const action = (fn: () => void) => {
    fn()
    setOpen(false)
  }
  return (
    <div
      className="nodrag nopan group/cell relative size-full border border-border bg-surface"
      draggable={writable}
      {...drag}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="pointer-events-none opacity-0"
        isConnectable={false}
      />
      <Button
        variant="ghost"
        className="size-full rounded-none p-0"
        aria-label={`选择分镜 ${slot + 1}`}
        onClick={() => editor.commands.select(groupId)}
        onDoubleClick={(event) => {
          event.stopPropagation()
          editor.commands.select(node.id)
        }}
      >
        {node.data.result ? (
          <CanvasPreviewImage
            className="pointer-events-none size-full object-cover"
            asset={node.data.result}
            alt={node.name}
            draggable={false}
          />
        ) : (
          <ImageIcon
            className="size-12 text-contrast/40 light:text-muted-foreground"
            strokeWidth={1.25}
            aria-hidden
          />
        )}
      </Button>
      <ImageTaskStatus nodeId={node.id} />
      {Editor && editing && (
        <NodeToolbar isVisible position={Position.Bottom} offset={12} style={{ zIndex: 1000 }}>
          <Editor node={node} />
        </NodeToolbar>
      )}
      {editing && node.data.result && (
        <NodeToolbar isVisible position={Position.Top} offset={12} style={{ zIndex: 1000 }}>
          <section
            aria-label="图片工具栏"
            data-canvas-controls
            className="flex max-w-[calc(100vw-24px)] flex-wrap items-center gap-0.5 rounded-xl border border-border bg-surface p-0.5"
          >
            {definition.workspaces
              ?.filter((tool) => writable || tool.readOnly)
              .map((tool) => (
                <ToolWorkspaceTrigger key={tool.id} tool={tool} nodeId={node.id} />
              ))}
          </section>
        </NodeToolbar>
      )}
      {grid?.showNumbers && (
        <span className="pointer-events-none absolute top-2 left-2 rounded bg-black/65 px-2 py-1 text-sm">
          {slot + 1}
        </span>
      )}
      <div className="absolute top-1 right-1 opacity-0 group-hover/cell:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100">
        <Popover.Root open={open} onOpenChange={setOpen}>
          <Popover.Trigger asChild>
            <IconButton aria-label={`分镜 ${slot + 1} 操作`} className="bg-black/60">
              <MoreHorizontal />
            </IconButton>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content side="right" sideOffset={8} className={panelClass}>
              <MenuList>
                <Button
                  variant="ghost"
                  className={actionClass}
                  onClick={() => action(() => editor.commands.select(node.id))}
                >
                  编辑图片
                </Button>
                {writable && (
                  <StoryMediaActions
                    group={groupId}
                    slot={slot}
                    node={node}
                    close={() => setOpen(false)}
                  />
                )}
                <Button
                  variant="ghost"
                  className={actionClass}
                  disabled={!node.data.result}
                  onClick={() => action(() => openWorkspace('image.preview', node.id))}
                >
                  预览
                </Button>
                <Button
                  variant="ghost"
                  className={actionClass}
                  disabled={!writable || slot === 0}
                  onClick={() =>
                    action(() => editor.commands.swapStorySlots(groupId, slot, slot - 1))
                  }
                >
                  向前移动
                </Button>
                <Button
                  variant="ghost"
                  className={actionClass}
                  disabled={!writable || slot === (grid?.slots.length ?? 0) - 1}
                  onClick={() =>
                    action(() => editor.commands.swapStorySlots(groupId, slot, slot + 1))
                  }
                >
                  向后移动
                </Button>
                <Button
                  variant="ghost"
                  className={actionClass}
                  disabled={!writable}
                  onClick={() => action(() => editor.commands.detachStorySlot(groupId, slot))}
                >
                  移出分镜组
                </Button>
                <Button
                  variant="ghost"
                  className={actionClass}
                  disabled={!writable}
                  onClick={() => action(() => editor.commands.clearStorySlots(groupId, slot))}
                >
                  删除图片
                </Button>
              </MenuList>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="pointer-events-none opacity-0"
        isConnectable={false}
      />
    </div>
  )
})
