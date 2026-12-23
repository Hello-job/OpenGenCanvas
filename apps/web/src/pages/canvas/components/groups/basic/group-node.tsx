import { Alert } from '@openmera/ui/components/ui/alert'
import { Spinner } from '@openmera/ui/components/ui/spinner'
import {
  CanvasNodeLockBadge,
  CanvasNodeLockFrame,
} from '@/pages/canvas/components/collaboration-status'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { memo, useState } from 'react'
import { useStore } from 'zustand'
import { NodeResizer, NodeToolbar, Position } from '@xyflow/react'
import { ScanLine, Ungroup, Play, Download } from 'lucide-react'
import { NodeTitle } from '@/pages/canvas/components/node-title'
import { IconButton } from '@openmera/ui/components/ui/button'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import type { NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { GroupColorMenu, GroupArrangeMenu } from './group-menus'
import { GroupConnectionHandle } from './group-connection-handle'
import { canConvertToStoryboard } from '@/pages/canvas/editor/groups/membership'
import { defaultGroupColor } from '@/pages/canvas/editor/groups/policy'
import { downloadableMembers } from '@/pages/canvas/editor/groups/download'
import { useGroupDownload } from '@/pages/canvas/hooks/use-group-download'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { ScriptGroupActions } from '@/pages/canvas/components/nodes/script/group-actions'
import { cn } from '@openmera/ui/lib/utils'

export const GroupNode = memo(function GroupNode({ node, selected }: NodeViewProps) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(node.id)
  const single = useStore(editor.session, (s) => s.selectedId === node.id)
  const [error, setError] = useState('')
  const convertible = useStore(editor.document, (s) => canConvertToStoryboard(s.nodes, node))
  const downloadable = useStore(
    editor.document,
    (s) => downloadableMembers(s.nodes, node).length > 0,
  )
  const download = useGroupDownload(editor, node.id)
  const color = node.data.group?.color ?? defaultGroupColor
  const run = (action: () => void) => {
    try {
      action()
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '操作失败')
    }
  }
  return (
    <div
      className={cn(
        'relative size-full border bg-contrast/5',
        selected ? 'border-contrast/60' : 'border-line',
      )}
      style={{ backgroundColor: color === 'transparent' ? 'transparent' : `${color}1f` }}
    >
      <div className="absolute inset-x-4 -top-9 flex h-8 items-center justify-between gap-3 text-sm text-contrast/70">
        <NodeTitle
          value={node.name}
          writable={writable}
          commit={(name) => editor.commands.renameNode(node.id, name)}
        />
        <CanvasNodeLockBadge nodeId={node.id} />
      </div>
      <CanvasNodeLockFrame nodeId={node.id} />
      <GroupConnectionHandle nodeId={node.id} selected={selected} />
      <NodeResizer
        isVisible={selected && single && writable}
        minWidth={100}
        minHeight={100}
        maxWidth={32768}
        maxHeight={32768}
        color="#aaa"
        handleClassName="!size-8 !border-0 !bg-transparent after:absolute after:inset-3 after:rounded-sm after:bg-selection"
        onResizeEnd={(_, p) =>
          editor.commands.resizeGroup(
            node.id,
            { x: p.x, y: p.y },
            { width: p.width, height: p.height },
          )
        }
      />
      <NodeToolbar
        isVisible={selected && single}
        position={Position.Top}
        offset={48}
        style={{ zIndex: 1000 }}
      >
        <section
          aria-label="分组工具栏"
          data-canvas-controls
          className="flex max-w-[calc(100vw-24px)] flex-wrap items-center gap-0.5 rounded-xl border border-border bg-surface p-0.5 text-sm shadow-panel"
        >
          <GroupColorMenu
            color={color}
            disabled={!writable}
            onChange={(value) => run(() => editor.commands.setGroupColor(node.id, value))}
          />
          <GroupArrangeMenu
            disabled={!writable}
            onSelect={(layout) => run(() => editor.commands.arrangeGroup(node.id, layout))}
          />
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-contrast/15" />
          {node.data.group?.scriptSource ? (
            <ScriptGroupActions node={node} />
          ) : (
            <Tooltip content="整组执行尚未接入服务端调度">
              <span aria-label="整组执行尚未接入服务端调度">
                <Button variant="ghost" disabled className="h-8 gap-1.5 px-2 text-sm">
                  <Play className="size-3.5" />
                  整组执行
                </Button>
              </span>
            </Tooltip>
          )}
          <Tooltip content={convertible ? null : '仅支持 1–25 个图片节点组成的组'}>
            <span>
              <Button
                variant="ghost"
                disabled={!writable || !convertible}
                className="h-8 gap-1.5 px-2 text-sm"
                onClick={() => run(() => editor.commands.convertGroup(node.id))}
              >
                <ScanLine className="size-3.5" />
                转分镜组
              </Button>
            </span>
          </Tooltip>
          <Button
            variant="ghost"
            className="h-8 gap-1.5 px-2 text-sm"
            disabled={!writable}
            onClick={() => run(() => editor.commands.ungroup(node.id))}
          >
            <Ungroup className="size-3.5" />
            解组
          </Button>
          <span aria-hidden="true" className="mx-1 h-5 w-px bg-contrast/15" />
          <IconButton
            className="size-8"
            aria-label="下载分组内容"
            disabled={download.busy || !downloadable}
            onClick={() => void download.download()}
          >
            {download.busy ? <Spinner aria-hidden /> : <Download />}
          </IconButton>
          {(error || download.error) && (
            <Alert className="w-full px-2 text-error">{error || download.error}</Alert>
          )}
        </section>
      </NodeToolbar>
    </div>
  )
})
