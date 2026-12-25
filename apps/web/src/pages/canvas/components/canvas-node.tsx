import { isTimelineNode } from '../editor/video/timeline-node'
import { timelineDefinition } from './nodes/video/timeline-node'
import { StoryboardCell } from './groups/grid/storyboard-cell'
import { memo } from 'react'
import { useStore } from 'zustand'
import type { NodeProps } from '@xyflow/react'
import type { FlowNode } from '@/pages/canvas/editor/flow-projection'
import { findNode } from '@/pages/canvas/editor/selectors'
import { useCanvasEditor } from './context'
import { canvasViewRegistry } from './groups/registry'

export const CanvasNodeView = memo(function CanvasNodeView(props: NodeProps<FlowNode>) {
  const editor = useCanvasEditor()
  const node = useStore(editor.document, (s) => findNode(s, props.data.nodeId))
  if (!node) return null
  const definition = isTimelineNode(node) ? timelineDefinition : canvasViewRegistry.get(node.type)
  if (props.data.groupId) return <StoryboardCell {...props} node={node} definition={definition} />
  const Component = definition.Component
  return <Component {...props} node={node} definition={definition} />
})
