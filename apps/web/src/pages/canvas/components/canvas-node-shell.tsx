import {
  useCanvasNodeWritable,
  useCanvasEditor,
  OutputContext,
} from '@/pages/canvas/components/context'
import { useInlineImageToolActive } from '@/pages/canvas/components/tools/workspace-context'
import { NodeMediaActions } from './node-media-actions'
import { NodeTitle } from './node-title'
import { CanvasNodeLockBadge, CanvasNodeLockFrame } from './collaboration-status'
import { memo, useContext, useRef, type ReactNode, type Ref } from 'react'
import { useStore } from 'zustand'
import {
  Handle,
  NodeToolbar,
  Position,
  useConnection,
  useStore as useFlowStore,
} from '@xyflow/react'
import { canConnect } from '@/pages/canvas/editor/document'
import { TiltCard } from '@/components/ui/beui/tilt-card'
import { CanvasConnectionHandle } from '@/pages/canvas/components/canvas-connection-handle'
import type { NodeViewProps } from './nodes/registry'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { cn } from '@openmera/ui/lib/utils'

export const CanvasNodeShell = memo(function CanvasNodeShell({
  selected,
  positionAbsoluteX,
  positionAbsoluteY,
  node,
  definition,
  children,
  sizeOverride,
  titleButtonRef,
  controls,
}: NodeViewProps & {
  children: ReactNode
  sizeOverride?: NonNullable<NodeViewProps['node']['size']>
  titleButtonRef?: Ref<HTMLButtonElement>
  controls?: ReactNode
}) {
  const inlineGrid = useInlineImageToolActive(node.id)
  const store = useCanvasEditor()
  const single = useStore(store.session, (s) => s.selectedId === node.id)
  const writable = useCanvasNodeWritable(node.id)
  const connectable = useStore(
    store.session,
    (s) =>
      s.writable &&
      (!s.collaboration ||
        (s.collaborationReady &&
          !s.locks.some((l) => l.nodeId === node.id && l.sessionId !== s.collaborationSession))),
  )
  const output = useContext(OutputContext)
  const down = useRef({ x: 0, y: 0 })
  const { Icon, Editor, acceptsInput, size: measure } = definition
  const { catalog } = useCanvasModels(store)
  const size = sizeOverride ?? measure(node, catalog)
  const mediaEditor = node.type === 'image' || node.type === 'video'
  const promptOffset = useFlowStore(({ transform: [x, , zoom], width }) => {
    if (!mediaEditor || !selected || !single || inlineGrid || width < 768) return 0
    const center = x + (positionAbsoluteX + size.width / 2) * zoom
    const gutter = 330 + 12
    return Math.min(width - gutter, Math.max(gutter, center)) - center
  })
  const connecting = useConnection((connection) => connection.inProgress)
  const handleClassName = cn(
    'z-10 opacity-0 transition-opacity duration-150',
    connectable &&
      'group-focus-within/flow-node:opacity-100 group-focus-within/node:opacity-100 group-hover/node:opacity-100',
    connectable && (selected || connecting) && 'opacity-100',
  )
  const point = useConnection((connection) => {
    if (!connectable || !connection.inProgress || connection.fromNode.id === node.id) return null
    const { width, height } = size
    const x = (connection.to.x - positionAbsoluteX) / width
    const y = (connection.to.y - positionAbsoluteY) / height
    const onHandle = connection.toNode?.id === node.id && connection.isValid
    if (!onHandle && (x < 0 || x > 1 || y < 0 || y > 1)) return null
    const reverse = connection.fromHandle.type === 'target'
    if (
      !canConnect(
        store.read(),
        reverse ? node.id : connection.fromNode.id,
        reverse ? connection.fromNode.id : node.id,
      )
    )
      return null
    return { x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
  })
  const handleKey = (
    event: React.KeyboardEvent<HTMLDivElement>,
    direction: 'source' | 'target',
  ) => {
    if (!connectable || !['Enter', ' '].includes(event.key)) return
    event.preventDefault()
    event.stopPropagation()
    const rect = event.currentTarget.getBoundingClientRect()
    output(node.id, { x: rect.right + 8, y: rect.top }, direction)
  }
  const handleClick = (event: React.MouseEvent<HTMLDivElement>, direction: 'source' | 'target') => {
    event.stopPropagation()
    if (!connectable) return
    if (Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) < 5)
      output(node.id, { x: event.clientX, y: event.clientY }, direction)
  }
  return (
    <div
      className="canvas-node group/node relative w-[350px] rounded-[var(--radius-content)]"
      style={{ width: size.width, height: size.height }}
      onPointerUp={(event) => {
        // Motion emits a keyboard-only pointerup without a physical pointer.
        // React Flow's selection pane must not release capture for that event.
        if (node.type === 'script' && !event.pointerType) event.stopPropagation()
      }}
      onPointerCancel={(event) => {
        // Blurring a keyboard-pressed Motion button emits the same synthetic event.
        if (node.type === 'script' && !event.pointerType) event.stopPropagation()
      }}
    >
      <div
        className={cn(
          'absolute inset-x-px -top-9 flex h-8 items-center justify-between gap-3 text-sm whitespace-nowrap text-muted-foreground',
          controls &&
            'pointer-events-none z-30 [&_button]:pointer-events-auto [&_input]:pointer-events-auto',
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <Icon size={14} className="shrink-0" />
          <NodeTitle
            buttonRef={titleButtonRef}
            value={node.name}
            writable={writable}
            commit={(name) => store.commands.renameNode(node.id, name)}
          />
        </div>
        <CanvasNodeLockBadge nodeId={node.id} />
      </div>
      {(acceptsInput ||
        (node.type === 'text' && node.data.authoring?.instruction !== undefined)) && (
        <CanvasConnectionHandle
          className={handleClassName}
          isConnectable={connectable}
          type="target"
          position={Position.Left}
          aria-label="输入连接"
          role="button"
          tabIndex={connectable ? 0 : -1}
          onPointerDown={(event) => {
            down.current = { x: event.clientX, y: event.clientY }
          }}
          onClick={(event) => handleClick(event, 'target')}
          onKeyDown={(event) => handleKey(event, 'target')}
        />
      )}
      {node.type === 'audio' && !acceptsInput && (
        <Handle
          type="target"
          position={Position.Left}
          isConnectable={false}
          className="pointer-events-none opacity-0"
        />
      )}
      <TiltCard
        point={point}
        className={cn(
          'h-full',
          selected ? 'border-selection ring-1 ring-selection' : 'border-line',
          node.type === 'text' &&
            !selected &&
            'group-hover/node:border-border-strong focus-within:border-border-strong',
          point && 'border-selection',
        )}
      >
        <div className="h-full">{children}</div>
      </TiltCard>
      {controls}
      {selected &&
        single &&
        !inlineGrid &&
        ['image', 'video', 'audio'].includes(node.type) &&
        !node.data.layerComposition && <NodeMediaActions node={node} />}
      <CanvasNodeLockFrame nodeId={node.id} />
      {node.type !== 'director' && node.type !== 'script' && (
        <CanvasConnectionHandle
          className={handleClassName}
          type="source"
          isConnectable={connectable}
          position={Position.Right}
          aria-label="输出连接"
          role="button"
          tabIndex={connectable ? 0 : -1}
          onKeyDown={(event) => handleKey(event, 'source')}
          onPointerDown={(event) => {
            down.current = { x: event.clientX, y: event.clientY }
          }}
          onClick={(event) => handleClick(event, 'source')}
        />
      )}
      {node.type === 'director' && (
        <Handle
          type="source"
          position={Position.Right}
          isConnectable={false}
          className="pointer-events-none opacity-0"
        />
      )}
      {Editor && (
        <NodeToolbar
          isVisible={selected && single && !inlineGrid}
          position={Position.Bottom}
          offset={12}
          className={
            mediaEditor
              ? 'max-md:bottom-32 max-md:left-1/2 max-md:-translate-x-1/2 max-md:transform-none!'
              : undefined
          }
          style={promptOffset ? { translate: `${promptOffset}px` } : undefined}
        >
          <Editor node={node} />
        </NodeToolbar>
      )}
    </div>
  )
})
