import { useContext, useRef } from 'react'
import { useStore } from 'zustand'
import { Position, useConnection } from '@xyflow/react'
import { CanvasConnectionHandle } from '@/pages/canvas/components/canvas-connection-handle'
import { OutputContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { connectionSources } from '@/pages/canvas/editor/document'
import { cn } from '@opengencanvas/ui/lib/utils'

export function GroupConnectionHandle({ nodeId, selected }: { nodeId: string; selected: boolean }) {
  const editor = useCanvasEditor()
  const output = useContext(OutputContext)
  const down = useRef({ x: 0, y: 0 })
  const hasSources = useStore(
    editor.document,
    (state) => connectionSources(state, nodeId).length > 0,
  )
  const connectable =
    useStore(
      editor.session,
      (state) =>
        state.writable &&
        (!state.collaboration ||
          (state.collaborationReady &&
            !state.locks.some(
              (lock) => lock.nodeId === nodeId && lock.sessionId !== state.collaborationSession,
            ))),
    ) && hasSources
  const connecting = useConnection((connection) => connection.inProgress)
  return (
    <CanvasConnectionHandle
      type="source"
      position={Position.Right}
      isConnectable={connectable}
      aria-label="分组输出连接"
      role="button"
      tabIndex={connectable ? 0 : -1}
      className={cn(
        'z-10 opacity-0 transition-opacity duration-150',
        connectable && 'group-focus-within/flow-node:opacity-100 group-hover/flow-node:opacity-100',
        connectable && (selected || connecting) && 'opacity-100',
      )}
      onPointerDown={(event) => {
        down.current = { x: event.clientX, y: event.clientY }
      }}
      onClick={(event) => {
        event.stopPropagation()
        if (!connectable) return
        if (Math.hypot(event.clientX - down.current.x, event.clientY - down.current.y) < 5)
          output(nodeId, { x: event.clientX, y: event.clientY })
      }}
      onKeyDown={(event) => {
        if (!connectable || !['Enter', ' '].includes(event.key)) return
        event.preventDefault()
        event.stopPropagation()
        const rect = event.currentTarget.getBoundingClientRect()
        output(nodeId, { x: rect.right + 8, y: rect.top })
      }}
    />
  )
}
