import { GroupConnectionHandle } from '../basic/group-connection-handle'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import {
  CanvasNodeLockBadge,
  CanvasNodeLockFrame,
} from '@/pages/canvas/components/collaboration-status'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { memo, useState } from 'react'
import { useStore } from 'zustand'
import { NodeToolbar, Position } from '@xyflow/react'
import { Group, ListOrdered, Ungroup, Trash2, Copy } from 'lucide-react'
import { NodeTitle } from '@/pages/canvas/components/node-title'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import type { NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import {
  storyboardSize,
  storyboardRatios,
  type StoryboardGrid,
} from '@/pages/canvas/editor/storyboard/layout'
import { GridMenu } from './grid-menu'
import { EmptyStoryCell } from './storyboard-cell'

export const StoryboardNode = memo(function StoryboardNode({ node, selected }: NodeViewProps) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(node.id)
  const single = useStore(editor.session, (s) => s.selectedId === node.id)
  const [error, setError] = useState('')
  const grid = node.data.storyboard!,
    size = storyboardSize(grid)
  const run = (action: () => void) => {
    try {
      action()
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败')
    }
  }
  return (
    <div data-storyboard-group className="relative size-full border border-border-strong bg-field">
      <div className="absolute inset-x-0 -top-9 flex h-8 items-center justify-between gap-3 text-sm text-contrast/60 light:text-muted-foreground">
        <div className="flex min-w-0 items-center gap-2">
          <NodeTitle
            value={node.name}
            writable={writable}
            commit={(name) => editor.commands.renameNode(node.id, name)}
          />
          <span className="shrink-0">{grid.slots.filter(Boolean).length} 张</span>
        </div>
        <CanvasNodeLockBadge nodeId={node.id} />
      </div>
      <CanvasNodeLockFrame nodeId={node.id} />
      <GroupConnectionHandle nodeId={node.id} selected={selected} />
      <NodeToolbar
        isVisible={selected && single}
        position={Position.Top}
        offset={48}
        style={{ zIndex: 1000 }}
      >
        <section
          data-canvas-controls
          className="flex max-w-[min(640px,90vw)] flex-wrap items-center gap-1 rounded-xl border border-border bg-surface p-1.5 text-sm shadow-panel"
        >
          <Select
            disabled={!writable}
            value={grid.aspectRatio}
            onValueChange={(value) =>
              editor.commands.storyboardLayout(node.id, {
                aspectRatio: value as StoryboardGrid['aspectRatio'],
              })
            }
          >
            <SelectTrigger
              aria-label="分镜画幅"
              className="h-8 w-auto border-0 bg-transparent px-2"
            >
              {grid.aspectRatio}
            </SelectTrigger>
            <SelectContent className="w-28">
              {storyboardRatios.map((ratio) => (
                <SelectItem key={ratio} value={ratio}>
                  {ratio}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <GridMenu
            label={`${grid.rows} × ${grid.columns}`}
            disabled={!writable}
            onSelect={(rows, columns) =>
              editor.commands.storyboardLayout(node.id, { rows, columns })
            }
          />
          <IconButton
            aria-label="显示分镜序号"
            aria-pressed={grid.showNumbers}
            disabled={!writable}
            onClick={() =>
              editor.commands.storyboardLayout(node.id, { showNumbers: !grid.showNumbers })
            }
          >
            <ListOrdered />
          </IconButton>
          <IconButton
            aria-label="清空分镜"
            disabled={!writable}
            onClick={() => editor.commands.clearStorySlots(node.id)}
          >
            <Trash2 />
          </IconButton>
          <IconButton
            aria-label="转为普通分组"
            disabled={!writable}
            onClick={() => run(() => editor.commands.convertGroup(node.id))}
          >
            <Group />
          </IconButton>
          <IconButton
            aria-label="解散分镜组"
            disabled={!writable}
            onClick={() => editor.commands.ungroup(node.id)}
          >
            <Ungroup />
          </IconButton>
          <IconButton
            aria-label="复制分镜组"
            disabled={!writable}
            onClick={() => run(() => editor.commands.duplicate(node.id))}
          >
            <Copy />
          </IconButton>
          {error && <Alert className="text-error">{error}</Alert>}
        </section>
      </NodeToolbar>
      {grid.slots.map((id, slot) =>
        id ? null : (
          <div
            key={slot}
            className="absolute grid place-items-center border border-border bg-contrast/5"
            style={{
              left: (slot % grid.columns) * size.cellWidth,
              top: Math.floor(slot / grid.columns) * size.cellHeight,
              width: size.cellWidth,
              height: size.cellHeight,
            }}
          >
            <EmptyStoryCell groupId={node.id} slot={slot} />
          </div>
        ),
      )}
    </div>
  )
})
