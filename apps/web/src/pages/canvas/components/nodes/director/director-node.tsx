import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { Play } from 'lucide-react'
import { StageIcon } from '@openmera/ui/components/icons/product-icons'
import { memo, lazy, Suspense, useContext, useEffect, useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import { useStore } from 'zustand'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import { defineNodeView, type NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { directorPolicy } from '@/pages/canvas/editor/nodes/director'
import {
  DirectorEntryContext,
  useCanvasEditor,
  PersistenceContext,
} from '@/pages/canvas/components/context'
import { useDirectorGeneration } from '@/pages/canvas/director/hooks/use-director-generation'
import { DirectorScenePrompt } from '@/pages/canvas/director/components/conversation/scene-prompt'
import { useDirectorDeskSessionStore as runtime } from '@/pages/canvas/director/store/director-session'
const Workspace = lazy(() => import('@/pages/canvas/director/workspace'))
const DirectorNode = memo(function DirectorNode(props: NodeViewProps) {
  const entry = useContext(DirectorEntryContext)
  const linked = entry?.nodeId === props.node.id
  const [opened, setOpen] = useState(false)
  const open = entry ? linked : opened
  const openWorkspace = () => (entry ? entry.navigate(props.node.id) : setOpen(true))
  const [mounted, setMounted] = useState(false)
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const single = useStore(editor.session, (state) => state.selectedId === props.node.id)
  const ai = useDirectorGeneration(
    editor,
    props.node,
    persistence?.controller,
    single || open,
    () => {},
  )
  const preview = props.node.data.director?.preview?.assetId
  const owner = runtime((state) => state.activeNodeId)
  const outputPending =
    props.node.data.director?.generation?.status === 'applied' &&
    props.node.data.director.generation.outputs?.some((output) => output.status === 'pending')
  const previewPending = props.node.data.director?.generation?.status === 'applied' && !preview
  const needed =
    open || !!outputPending || previewPending || (mounted && !!persistence?.controller.dirty)
  useEffect(() => {
    if (needed && !mounted && !runtime.getState().activeNodeId) {
      runtime.setState({ activeNodeId: props.node.id })
      setMounted(true)
    } else if (!needed && mounted) setMounted(false)
  }, [needed, mounted, owner, props.node.id])
  useEffect(
    () => () => {
      if (runtime.getState().activeNodeId === props.node.id) runtime.getState().close()
    },
    [props.node.id],
  )
  return (
    <CanvasNodeShell {...props}>
      <div className="relative flex h-full min-h-40 items-center justify-center overflow-hidden rounded-[calc(var(--radius-content)-1px)] bg-field">
        {preview && (
          <CanvasPreviewImage
            className="absolute inset-0 size-full object-cover"
            src={`/api/v1/image-assets/${preview}`}
            alt="导演台预览"
            draggable={false}
          />
        )}
        {preview ? (
          <Button
            size="sm"
            variant="secondary"
            className="nodrag relative z-10 gap-2 bg-surface/90"
            onClick={openWorkspace}
          >
            <Play className="size-3.5" />
            打开导演台
          </Button>
        ) : (
          <IconButton
            aria-label="打开导演台"
            className="nodrag size-16 text-muted-foreground [&_svg]:size-12"
            onClick={openWorkspace}
          >
            <StageIcon strokeWidth={1.25} />
          </IconButton>
        )}
      </div>
      <NodeToolbar
        isVisible={props.selected && single && !open}
        position={Position.Bottom}
        offset={12}
      >
        {!open && <DirectorScenePrompt controller={ai} />}
      </NodeToolbar>
      {mounted && (
        <Suspense
          fallback={
            <p role="status" className="text-sm">
              加载导演台…
            </p>
          }
        >
          <Workspace
            nodeId={props.node.id}
            visible={open}
            onClosed={() => {
              setOpen(false)
              if (linked) entry.navigate()
            }}
            generation={ai}
          />
        </Suspense>
      )}
    </CanvasNodeShell>
  )
})
export const directorDefinition = defineNodeView(directorPolicy, {
  label: '3D 导演台',
  Icon: StageIcon,
  Component: DirectorNode,
})
