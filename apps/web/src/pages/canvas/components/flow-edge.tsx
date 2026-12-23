import { memo } from 'react'
import {
  BaseEdge,
  Position,
  getBezierPath,
  useStore,
  type EdgeProps,
  type ConnectionLineComponentProps,
} from '@xyflow/react'
import { useReducedMotion } from 'motion/react'
import { useStore as useDocumentStore } from 'zustand'
import { Plus } from 'lucide-react'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { ConnectionBeam } from '@/pages/canvas/components/connection-beam'
import { connectionSources } from '@/pages/canvas/editor/document'

/** Shared by saved edges, the live drag preview and the pending creation preview. */
export function FlowingPath({
  path,
  active = false,
  flowing = active,
  invalid = false,
  screenScale = 1,
}: {
  path: string
  active?: boolean
  flowing?: boolean
  invalid?: boolean
  // Only screen-coordinate previews need an explicit scale; React Flow scales its own paths.
  screenScale?: number
}) {
  const reduce = useReducedMotion()
  return (
    <g aria-hidden="true" className="pointer-events-none" data-flowing-path>
      <path
        d={path}
        fill="none"
        stroke={
          invalid
            ? 'var(--color-warning)'
            : active
              ? 'var(--color-soft)'
              : 'var(--color-muted-foreground)'
        }
        strokeWidth={1.4 * screenScale}
      />
      {flowing && !reduce && !invalid && <ConnectionBeam path={path} screenScale={screenScale} />}
    </g>
  )
}

export const FlowEdge = memo(function FlowEdge(props: EdgeProps) {
  // React Flow anchors at the outside of our 18px handles; the card is at their center.
  const [path] = getBezierPath({ ...props, sourceX: props.sourceX - 9, targetX: props.targetX + 9 })
  const flowing = props.data?.flowing === true
  return (
    <>
      <BaseEdge id={props.id} path={path} interactionWidth={24} style={{ stroke: 'transparent' }} />
      <FlowingPath path={path} active={props.selected || flowing} flowing={flowing} />
    </>
  )
})

export function FlowConnection({
  fromX,
  fromY,
  toX,
  toY,
  fromPosition,
  toPosition,
  connectionStatus,
  fromHandle,
  fromNode,
}: ConnectionLineComponentProps) {
  const nodeLookup = useStore((state) => state.nodeLookup)
  const editor = useCanvasEditor()
  const nodes = useDocumentStore(editor.document, (state) => state.nodes)
  const reverse = fromHandle.type === 'target'
  if (fromNode.type === 'group' && !reverse) {
    return (
      <>
        {connectionSources({ nodes, edges: [] }, fromNode.id).map((member) => {
          const internal = nodeLookup.get(member.id)
          if (!internal) return null
          const handle = internal.internals.handleBounds?.source?.[0]
          const [path] = getBezierPath({
            sourceX:
              internal.internals.positionAbsolute.x +
              (handle ? handle.x + handle.width / 2 : (internal.measured.width ?? 0)),
            sourceY:
              internal.internals.positionAbsolute.y +
              (handle ? handle.y + handle.height / 2 : (internal.measured.height ?? 0) / 2),
            targetX: toX,
            targetY: toY,
            sourcePosition: Position.Right,
            targetPosition: toPosition,
          })
          return (
            <FlowingPath
              key={member.id}
              path={path}
              active
              invalid={connectionStatus === 'invalid'}
            />
          )
        })}
        <g
          transform={`translate(${toX} ${toY})`}
          aria-hidden="true"
          className="pointer-events-none"
        >
          <circle
            r={16}
            fill="var(--color-surface-dim)"
            stroke="var(--color-border-strong)"
            strokeWidth={1.4}
          />
          <Plus x={-7} y={-7} width={14} height={14} stroke="var(--color-soft)" />
        </g>
      </>
    )
  }
  const [path] = getBezierPath({
    sourceX: reverse ? toX : fromX,
    sourceY: reverse ? toY : fromY,
    targetX: reverse ? fromX : toX,
    targetY: reverse ? fromY : toY,
    sourcePosition: reverse ? toPosition : fromPosition,
    targetPosition: reverse ? fromPosition : toPosition,
  })
  return <FlowingPath path={path} active invalid={connectionStatus === 'invalid'} />
}
