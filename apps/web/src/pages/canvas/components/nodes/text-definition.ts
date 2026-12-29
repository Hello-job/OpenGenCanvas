import { TextIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { textPolicy } from '@/pages/canvas/editor/nodes/text'
import { defineNodeView } from './registry'
import { TextAssistant } from '../text-assistant'
import { TextNode } from './text-node'

export const textDefinition = defineNodeView(textPolicy, {
  label: '文本',
  Icon: TextIcon,
  Component: TextNode,
  Editor: TextAssistant,
})
