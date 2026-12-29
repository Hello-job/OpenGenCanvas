import { ImageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { imagePolicy } from '@/pages/canvas/editor/nodes/image'
import { defineNodeView } from '../registry'
import { ImageNode } from './image-node'
import { ImageEditor } from './image-editor'
import { imageTools, imageWorkspaces } from './tools'

export const imageDefinition = defineNodeView(imagePolicy, {
  label: '图片',
  Icon: ImageIcon,
  Component: ImageNode,
  Editor: ImageEditor,
  tools: imageTools,
  workspaces: imageWorkspaces,
})
