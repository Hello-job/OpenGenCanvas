import { groupTools } from './tools'
import { GroupIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { groupPolicy } from '@/pages/canvas/editor/groups/policy'
import { defineNodeView } from '@/pages/canvas/components/nodes/registry'
import { GroupNode } from './group-node'
export const groupDefinition = defineNodeView(groupPolicy, {
  tools: groupTools,
  label: '分组',
  Icon: GroupIcon,
  Component: GroupNode,
})
