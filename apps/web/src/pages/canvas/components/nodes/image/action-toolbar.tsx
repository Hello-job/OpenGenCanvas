import { useContext } from 'react'
import { AnnotateIcon, MultiAngleIcon } from './tool-icons'
import { Download, Maximize } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { NodeToolbar, Position } from '@xyflow/react'
import {
  ActiveToolWorkspaceContext,
  useToolWorkspace,
  type ToolWorkspaceDefinition,
} from '@/pages/canvas/components/tools/workspace-context'
import { ToolWorkspaceTrigger } from '@/pages/canvas/components/tools/workspace-trigger'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { MoreImageTools } from './recipes/more-tools'

const primary = [
  'image.crop',
  'image.multi-angle',
  'image.repaint',
  'image.lighting',
  'image.layers',
  'image.grid-split',
]
export function ImageActionToolbar({
  node,
  visible,
  writable,
  tools,
}: {
  node: CanvasNode
  visible: boolean
  writable: boolean
  tools: readonly ToolWorkspaceDefinition[]
}) {
  const open = useToolWorkspace()
  const active = useContext(ActiveToolWorkspaceContext)
  const composite = !!node.data.layerComposition
  const url = node.data.result?.url
  const spherical = node.data.imageRecipe?.id === 'spherical_panorama'
  if (!url) return null
  return (
    <NodeToolbar nodeId={node.id} isVisible={visible} position={Position.Top} offset={38}>
      <section
        aria-label="图片工具栏"
        data-image-toolbar-node={node.id}
        data-canvas-controls
        className="nodrag nopan nowheel flex h-10 w-max max-w-[calc(100vw-24px)] [scrollbar-width:none] items-center gap-1.5 overflow-x-auto overflow-y-hidden overscroll-x-contain rounded-dialog border border-line bg-surface/95 px-2 whitespace-nowrap text-soft shadow-panel backdrop-blur [&::-webkit-scrollbar]:hidden"
      >
        {writable &&
          primary
            .filter((id) => !composite || id === 'image.layers')
            .map((id) => {
              const tool = tools.find((t) => t.id === id)
              return tool && <ToolWorkspaceTrigger key={id} tool={tool} nodeId={node.id} />
            })}
        {!composite && (
          <Button
            variant="ghost"
            size="sm"
            disabled={active?.busy}
            className="h-8 shrink-0 gap-1 px-2 text-soft"
            onClick={() =>
              writable && !spherical
                ? open('image.sheets', node.id, { preset: 'spherical_panorama' })
                : open('image.panorama', node.id)
            }
          >
            <MultiAngleIcon className="size-3.5" />
            720° 全景
          </Button>
        )}
        {writable && !composite && <MoreImageTools nodeId={node.id} tools={tools} />}
        <span aria-hidden className="mx-1 h-4 w-px shrink-0 bg-line" />
        {writable && !composite && (
          <Tooltip content="标注">
            <Button
              aria-label="标注"
              variant="ghost"
              size="icon"
              disabled={active?.busy}
              className="size-8 shrink-0"
              onClick={() => open('image.annotation', node.id)}
            >
              <AnnotateIcon className="size-3.5" />
            </Button>
          </Tooltip>
        )}
        {!composite && (
          <Tooltip content="下载">
            <a
              href={url + (url.includes('?') ? '&' : '?') + 'download=1'}
              download={node.name}
              className="grid size-8 shrink-0 place-items-center rounded-control hover:bg-surface-hover"
              aria-label="下载"
            >
              <Download className="size-3.5" />
            </a>
          </Tooltip>
        )}
        <Tooltip content="全屏">
          <Button
            aria-label="全屏"
            variant="ghost"
            size="icon"
            disabled={active?.busy}
            className="size-8 shrink-0"
            onClick={() => open('image.preview', node.id)}
          >
            <Maximize className="size-3.5" />
          </Button>
        </Tooltip>
      </section>
    </NodeToolbar>
  )
}
