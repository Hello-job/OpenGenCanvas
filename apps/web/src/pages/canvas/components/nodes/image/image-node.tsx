import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { ImageActionToolbar } from './action-toolbar'
import { Globe } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import {
  useToolWorkspace,
  useImageToolHidesToolbar,
  ActiveToolWorkspaceContext,
} from '@/pages/canvas/components/tools/workspace-context'
import { ImageTaskStatus } from './task-status'
import { memo, useMemo, useContext } from 'react'
import { useStore } from 'zustand'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import type { NodeViewProps } from '../registry'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { LayerScene } from './layers/scene'
import { ImageOutputSelector } from './output-selector'
import { selectedImageResult } from '@/pages/canvas/editor/image/outputs'
import { NodeHistoryButton } from '../generation-history/node-history-button'

export const ImageNode = memo(function ImageNode(props: NodeViewProps) {
  const {
    node: original,
    definition: { Icon },
  } = props
  const open = useToolWorkspace()
  const hideToolbar = useImageToolHidesToolbar(original.id)
  const active = useContext(ActiveToolWorkspaceContext)
  const expanding = active?.nodeId === original.id && active.id === 'image.expand'
  const editor = useCanvasEditor()
  const task = useImageNodeTask(editor, original.id)
  const single = useStore(editor.session, (s) => s.selectedId === original.id)
  const writable = useCanvasNodeWritable(original.id)
  // Read-only viewers can see completed image jobs without writing the document.
  const node = useMemo(
    () =>
      !writable &&
      task?.status === 'succeeded' &&
      selectedImageResult(original, task) &&
      selectedImageResult(original, task)?.id !== original.data.result?.id
        ? { ...original, data: { ...original.data, result: selectedImageResult(original, task) } }
        : original,
    [original, writable, task],
  )
  const result = node.data.result
  if (node.data.imageEditor) {
    const openEditor = () => {
      if (writable) open('image.studio', node.id)
    }
    return (
      <CanvasNodeShell {...props} node={node}>
        <div
          data-canvas-selection-body="primary"
          role="presentation"
          onDoubleClick={(event) => {
            event.stopPropagation()
            openEditor()
          }}
          className="group/studio relative grid size-full place-items-center overflow-hidden rounded-content bg-surface-dim"
        >
          {result && (
            <CanvasPreviewImage
              asset={result}
              alt={node.name}
              draggable={false}
              className="absolute inset-0 size-full object-contain"
            />
          )}
          <div
            className={cn(
              'pointer-events-none relative flex size-full flex-col items-center justify-center gap-4',
              result &&
                'opacity-0 transition-opacity group-focus-within/studio:opacity-100 group-hover/studio:opacity-100 motion-reduce:transition-none [@media(hover:none)]:opacity-100',
            )}
          >
            {!result && (
              <Icon size={48} strokeWidth={1.25} aria-hidden className="text-muted-foreground" />
            )}
            <Button
              size="sm"
              variant="secondary"
              disabled={!writable}
              className="nodrag nopan pointer-events-auto"
              onClick={(event) => {
                event.stopPropagation()
                openEditor()
              }}
            >
              打开编辑器
            </Button>
          </div>
        </div>
      </CanvasNodeShell>
    )
  }
  return (
    <CanvasNodeShell {...props} node={node}>
      {result && (
        <ImageActionToolbar
          node={node}
          visible={props.selected && single && !hideToolbar}
          writable={writable}
          tools={props.definition.workspaces ?? []}
        />
      )}
      <div className="relative grid h-full place-items-center overflow-hidden rounded-[calc(var(--radius-content)-1px)] text-muted-foreground">
        {result ? (
          node.data.layerComposition ? (
            <div data-canvas-selection-body="primary" className="size-full">
              <LayerScene doc={node.data.layerComposition} preview />
            </div>
          ) : (
            <CanvasPreviewImage
              data-canvas-selection-body="primary"
              asset={result}
              alt={node.data.prompt || node.name}
              draggable={false}
              className={
                expanding ? 'size-full object-contain opacity-0' : 'size-full object-contain'
              }
            />
          )
        ) : (
          <Icon size={48} strokeWidth={1.25} aria-hidden />
        )}
        {result &&
          node.data.imageRecipe?.id === 'spherical_panorama' &&
          props.selected &&
          single &&
          !hideToolbar && (
            <IconButton
              aria-label="查看全景"
              title="查看全景"
              className="nodrag nopan absolute top-2 right-2 size-8 rounded-control bg-surface/85"
              onClick={() => open('image.panorama', node.id)}
            >
              <Globe className="size-3.5" />
            </IconButton>
          )}
        <ImageTaskStatus nodeId={node.id} emptyMedia={!result} />
        {!expanding && !node.data.layerComposition && (
          <NodeHistoryButton nodeId={node.id} name={node.name} kind="image" />
        )}
        {props.selected && single && !expanding && !node.data.layerComposition && (
          <ImageOutputSelector
            nodeId={node.id}
            task={task}
            assetId={result?.id}
            writable={writable}
          />
        )}
      </div>
    </CanvasNodeShell>
  )
})
