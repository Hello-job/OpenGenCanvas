import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useState } from 'react'
import { Copy, FolderPlus, Maximize2, RotateCcw, Tag } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useStore } from 'zustand'
import { useStore as useFlowStore } from '@xyflow/react'
import { ColorWheel } from '@/components/ui/color-wheel'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { memberIds } from '@/pages/canvas/editor/groups/membership'
import type { CanvasNode } from '@/pages/canvas/editor/document'

export function TextNodeToolbar({
  node,
  selected,
  writable,
  onRename,
  onOpen,
}: {
  node: CanvasNode
  selected: boolean
  writable: boolean
  onRename: () => void
  onOpen: () => void
}) {
  const canvas = useCanvasEditor()
  const zoom = useFlowStore((state) => state.transform[2])
  const [palette, setPalette] = useState(false)
  const [error, setError] = useState('')
  const canGroup = useStore(
    canvas.document,
    (state) => !state.nodes.some((item) => memberIds(item).includes(node.id)),
  )
  const run = (action: () => void) => {
    try {
      action()
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : '操作失败')
    }
  }
  return (
    <div
      data-canvas-controls
      style={{ scale: 1 / zoom, paddingBottom: 36 * zoom + 8 }}
      className={cn(
        'nodrag nopan invisible absolute bottom-full left-1/2 z-20 origin-bottom -translate-x-1/2',
        'group-focus-within/flow-node:visible group-focus-within/node:visible group-hover/node:visible',
        (selected || palette) && 'visible',
      )}
    >
      <div
        role="group"
        aria-label="文本节点工具栏"
        className="flex w-max items-center gap-0.5 rounded-[var(--radius-navigation)] border border-line bg-surface p-1 shadow-panel"
      >
        <Popover.Root open={palette} onOpenChange={setPalette}>
          <Tooltip content="节点颜色">
            <Popover.Trigger asChild>
              <Button
                variant="ghost"
                size="icon"
                className="size-9 rounded-lg"
                disabled={!writable}
                aria-label="节点颜色"
              >
                <span
                  className="size-3.5 rounded-full border border-border-strong bg-foreground"
                  style={node.data.textColor ? { backgroundColor: node.data.textColor } : undefined}
                />
              </Button>
            </Popover.Trigger>
          </Tooltip>
          <Popover.Portal>
            <Popover.Content
              sideOffset={8}
              collisionPadding={12}
              aria-label="选择节点颜色"
              data-canvas-controls
              className="z-[1200] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm shadow-panel"
            >
              <IconButton
                aria-label="恢复默认颜色"
                disabled={!writable || !node.data.textColor}
                onClick={() => run(() => canvas.commands.tintText(node.id, undefined))}
              >
                <RotateCcw />
              </IconButton>
              <ColorWheel
                value={node.data.textColor ?? ''}
                disabled={!writable}
                onChange={(value) => run(() => canvas.commands.tintText(node.id, value))}
              />
              {error && <FormError>{error}</FormError>}
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
        <span aria-hidden className="mx-1 h-4 w-px bg-line" />
        <IconButton aria-label="重命名节点" disabled={!writable} onClick={onRename}>
          <Tag />
        </IconButton>
        <IconButton
          aria-label="创建副本"
          disabled={!writable}
          onClick={() => run(() => canvas.commands.duplicate(node.id))}
        >
          <Copy />
        </IconButton>
        <IconButton
          aria-label="创建分组"
          disabled={!writable || !canGroup}
          onClick={() => run(() => canvas.commands.group([node.id]))}
        >
          <FolderPlus />
        </IconButton>
        <IconButton aria-label="打开文本编辑器" onClick={onOpen}>
          <Maximize2 />
        </IconButton>
      </div>
      {!palette && error && <FormError>{error}</FormError>}
    </div>
  )
}
