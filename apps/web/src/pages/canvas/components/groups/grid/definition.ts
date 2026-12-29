import { storyboardTools } from './tools'
import { StoryboardIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { storyboardPolicy } from '@/pages/canvas/editor/storyboard/policy'
import { defineNodeView } from '@/pages/canvas/components/nodes/registry'
import { StoryboardNode } from './storyboard-node'
export const storyboardDefinition = defineNodeView(storyboardPolicy, {
  tools: storyboardTools,
  label: '分镜组',
  Icon: StoryboardIcon,
  Component: StoryboardNode,
})
