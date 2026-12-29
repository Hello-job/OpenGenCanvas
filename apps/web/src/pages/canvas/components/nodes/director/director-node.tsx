import { Box } from 'lucide-react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { CanvasPreviewImage } from '@/pages/canvas/components/canvas-preview-image'
import { memo, lazy, Suspense, useContext, useEffect, useState } from 'react'
import { CanvasNodeShell } from '@/pages/canvas/components/canvas-node-shell'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { defineNodeView, type NodeViewProps } from '@/pages/canvas/components/nodes/registry'
import { directorPolicy } from '@/pages/canvas/editor/nodes/director'
import {
  DirectorEntryContext,
  useCanvasEditor,
  useCanvasNodeWritable,
  PersistenceContext,
} from '@/pages/canvas/components/context'
import { useDirectorGeneration } from '@/pages/canvas/director/hooks/use-director-generation'
import { useDirectorDeskSessionStore as runtime } from '@/pages/canvas/director/store/director-session'
const copy = canvasMessages.directorDesk
const Workspace = lazy(() => import('@/pages/canvas/director/workspace'))
const DirectorNode = memo(function DirectorNode(props: NodeViewProps) {
  const entry = useContext(DirectorEntryContext)
  const linked = entry?.nodeId === props.node.id
  const [opened, setOpen] = useState(false)
  const open = entry ? linked : opened
  const writable = useCanvasNodeWritable(props.node.id)
  const openWorkspace = () => {
    if (!writable) return
    if (entry) entry.navigate(props.node.id)
    else setOpen(true)
  }
  const [mounted, setMounted] = useState(false)
  const editor = useCanvasEditor()
  const persistence = useContext(PersistenceContext)
  const ai = useDirectorGeneration(editor, props.node, persistence?.controller, open, () => {})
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
      <div
        data-director-node={props.node.id}
        className="h-full p-2 text-center text-sm"
        onDoubleClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) return
          event.stopPropagation()
          openWorkspace()
        }}
      >
        <div className="relative flex size-full items-center justify-center overflow-hidden rounded-control">
          {preview && (
            <>
              <CanvasPreviewImage
                className="pointer-events-none absolute inset-0 size-full object-cover"
                src={'/api/v1/image-assets/' + preview}
                alt={copy.preview}
                draggable={false}
              />
              <div className="pointer-events-none absolute inset-0 bg-black/55" />
            </>
          )}
          <div className="relative flex w-full max-w-[300px] flex-col items-center gap-3">
            <Box
              aria-hidden
              strokeWidth={1.5}
              className={preview ? 'size-8 text-white' : 'size-8 text-muted-foreground'}
            />
            <Button
              size="sm"
              disabled={!writable}
              className="nodrag nopan text-sm"
              onClick={(event) => {
                event.stopPropagation()
                openWorkspace()
              }}
            >
              {copy.open}
            </Button>
            {!preview && (
              <p className="absolute inset-x-0 top-full mt-3 text-muted-foreground">{copy.hint}</p>
            )}
          </div>
        </div>
      </div>
      {mounted && (
        <Suspense
          fallback={
            <p role="status" className="text-sm">
              {copy.loading}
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
  label: copy.label,
  Icon: Box,
  Component: DirectorNode,
})
