import { ImageReferences } from './image-references'
import { CinemaToolbar } from '@/pages/canvas/components/cinema-kit/toolbar'
import { useStore } from 'zustand'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import { ImageOutputControl, BatchGenerateButton } from './recipes/output-control'
import { ImageStyleControl } from './recipes/style-control'
import { ImageRecipeControls, ImageRecipeChip } from './recipes/controls'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { useToolWorkspace } from '@/pages/canvas/components/tools/workspace-context'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { PromptEditorFrame } from '@/pages/canvas/components/prompt-editor-frame'
import { PromptInput } from '@/pages/canvas/components/prompt-input'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import { MediaGenerateButton } from '@/pages/canvas/components/media-generate-button'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'

export function ImageEditor({ node }: { node: CanvasNode }) {
  const open = useToolWorkspace()
  const editor = useCanvasEditor()
  const { catalog } = useCanvasModels(editor)
  const task = useImageNodeTask(editor, node.id)
  const hasInputs = useStore(editor.document, (state) =>
    state.edges.some((edge) => edge.target === node.id),
  )
  if (node.data.imageEditor) return null
  if (node.data.layerComposition)
    return (
      <div className="flex justify-end p-2">
        <Button className="min-h-8 px-3" onClick={() => open('image.layers', node.id)}>
          编辑图层
        </Button>
      </div>
    )
  if (
    node.data.result &&
    !task &&
    !hasInputs &&
    !node.data.prompt &&
    !node.data.promptParts?.length &&
    !node.data.cinemaLook &&
    !node.data.imageRecipe &&
    !node.data.imageOperation &&
    !node.data.repaint &&
    !node.data.outputSelection &&
    !node.data.imageBatch
  )
    return null
  const hasCinemaToolbar = !node.data.repaint && !node.data.imageOperation
  return (
    <PromptEditorFrame
      label="图片节点编辑器"
      toolbar={hasCinemaToolbar && <CinemaToolbar key={node.id} node={node} />}
      responsive
    >
      {(expanded, windowAction, cinemaAction) => (
        <>
          <PromptInput
            tools={
              !node.data.imageOperation && !node.data.repaint && <ImageReferences node={node} />
            }
            referenceActions={
              windowAction && (
                <>
                  {cinemaAction}
                  {windowAction}
                </>
              )
            }
            toolsOpen={hasCinemaToolbar && !cinemaAction}
            prefix={
              node.data.imageRecipe && node.data.imageRecipe.id !== 'custom' ? (
                <ImageRecipeChip node={node} />
              ) : undefined
            }
            node={node}
            expanded={expanded}
            placeholder="描述你想创作的画面…"
          />
          {node.data.imageOperation ? (
            <div className="flex items-center justify-end gap-3 px-3 pb-2 text-sm text-soft">
              <span>
                {catalog.find((model) => model.id === node.data.generation?.modelId)?.name}
              </span>
              {node.data.imageOperation.frame && (
                <span>
                  {node.data.imageOperation.frame.width} × {node.data.imageOperation.frame.height}
                </span>
              )}
              <MediaGenerateButton nodeId={node.id} />
            </div>
          ) : (
            <ModelControls
              modelKind="image"
              node={node}
              store={editor}
              expanded={expanded}
              parameterSummarySuffix={(node.data.imageBatch?.count ?? 1) + '张'}
              parameterControls={<ImageOutputControl node={node} />}
            >
              <ImageRecipeControls node={node} />
              <ImageStyleControl node={node} />
              {(node.data.imageBatch?.count ?? 1) > 1 ? (
                <BatchGenerateButton node={node} />
              ) : (
                <MediaGenerateButton nodeId={node.id} />
              )}
            </ModelControls>
          )}
        </>
      )}
    </PromptEditorFrame>
  )
}
