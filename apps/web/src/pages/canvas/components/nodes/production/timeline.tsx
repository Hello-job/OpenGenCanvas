import { downloadEditedVideo } from '@/pages/tools/video-editor/runtime/download-video'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { VideoEditingWorkspace } from '@/pages/tools/video-editor/workspace'
import { editorCopy as copy } from '@/i18n/messages/video-editor'
import type { VideoEditDocument } from '@/components/video-editor/types'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import { createMediaUploadOperation } from '../../../editor/media/upload-operation'
import { canvasTimeline, simpleTimeline } from '../../../editor/video/timeline'
import { isTimelineNode, timelineDraftKey } from '../../../editor/video/timeline-node'
import { connectTimelineInput, insertTimelineInput } from '../../../editor/video/timeline-media'
import { useCanvasNodeWritable } from '../../context'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { useProductionTool } from './dialog'

export default function Timeline(props: ToolWorkspaceProps) {
  const tool = useProductionTool(props)
  const { editor, save } = tool
  const { nodeId } = props
  const writable = useCanvasNodeWritable(nodeId)
  const exporting = useStore(
    editor.timelineExports.store,
    (s) => s.tasks.get(nodeId)?.status === 'running',
  )
  const nodes = useStore(editor.document, (s) => s.nodes)
  const edges = useStore(editor.document, (s) => s.edges)
  const graph = useMemo(() => canvasTimeline({ nodes, edges }, nodeId), [nodes, edges, nodeId])
  const [start] = useState(graph)
  const [uploading, setUploading] = useState(false)
  const operation = useRef<ReturnType<typeof createMediaUploadOperation> | null>(null)
  useEffect(() => () => operation.current?.dispose(), [])
  if (!save || !tool.node) return null
  const dedicated = isTimelineNode(tool.node)
  const assets = dedicated ? graph.connected : new Set(graph.sources.map((s) => s.id))
  const draftKey = timelineDraftKey(save.userId, save.controller.canvasId, nodeId)
  const rememberCuts = (doc: VideoEditDocument) => {
    if (!dedicated || !writable || start.missing || !editor.canEditNode(nodeId)) return
    const timeline = doc.clips.length ? simpleTimeline(doc, assets) : []
    if (
      timeline &&
      JSON.stringify(timeline) !== JSON.stringify(tool.node?.data.authoring?.timeline)
    )
      editor.commands.setAuthoring(nodeId, { timeline })
  }
  const upload = async (files: File[]) => {
    if (!files.length || operation.current || !writable) return
    setUploading(true)
    props.onBusyChange?.(true)
    tool.setError('')
    try {
      for (const file of files) {
        const { controller, current } = tool.check()
        const job = createMediaUploadOperation(
          editor,
          controller,
          file,
          current.position,
          uploadCanvasMedia,
          undefined,
          undefined,
          (input) => {
            tool.check()
            if (!insertTimelineInput(editor, nodeId, input)) throw new Error(copy.connectionError)
          },
        )
        operation.current = job
        await job.run()
      }
    } catch (error) {
      tool.setError(error instanceof Error ? error.message : copy.connectionError)
    } finally {
      operation.current = null
      setUploading(false)
      props.onBusyChange?.(false)
    }
  }
  return (
    <>
      <VideoEditingWorkspace
        draftKey={draftKey}
        title={tool.node.name || copy.title}
        initial={start.project}
        sources={graph.sources}
        own={graph.own}
        connected={graph.connected}
        missing={graph.missing}
        scopeId={editor.read().scopeId}
        readOnly={!writable}
        saving={tool.dialog.busy}
        uploading={uploading}
        onImport={dedicated ? (files) => void upload(files) : undefined}
        onConnect={
          dedicated
            ? (source) => {
                try {
                  tool.check()
                  if (connectTimelineInput(editor, nodeId, source)) return true
                  tool.setError(copy.connectionError)
                } catch (error) {
                  tool.setError(error instanceof Error ? error.message : copy.connectionError)
                }
                return false
              }
            : undefined
        }
        onClose={(doc) => {
          rememberCuts(doc)
          props.onClose()
        }}
        projectActions={
          dedicated
            ? undefined
            : (doc) => {
                const timeline = simpleTimeline(doc, assets)
                return (
                  timeline && (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() =>
                        void tool.run(async () => {
                          tool.check()
                          editor.commands.setAuthoring(nodeId, { timeline })
                        })
                      }
                    >
                      {copy.saveTimeline}
                    </Button>
                  )
                )
              }
        }
        exporting={exporting}
        onBackgroundExport={
          dedicated
            ? async ({ document, settings, destination }) => {
                if (exporting || !writable) return
                tool.check()
                rememberCuts(document)
                const doc = structuredClone(document)
                const label = settings.fileName || tool.node?.name || copy.title
                let inserted = false
                const task = editor.timelineExports.start(
                  nodeId,
                  editor.read().hydration,
                  async (signal, progress) => {
                    const { controller } = tool.check()
                    if (!inserted) {
                      const { exportEdit } =
                        await import('@/pages/tools/video-editor/runtime/export-video')
                      signal.throwIfAborted()
                      const { blob } = await exportEdit(doc, signal, progress, settings)
                      signal.throwIfAborted()
                      if (destination !== 'canvas')
                        return () => downloadEditedVideo(blob, label, settings.format)
                      progress(99)
                      await tool.output(blob, label, undefined, signal)
                      inserted = true
                    }
                    await controller.flush()
                  },
                )
                props.onClose()
                await task
              }
            : undefined
        }
        onCanvasExport={
          dedicated
            ? undefined
            : (blob, label, doc) =>
                tool.run(async () => {
                  tool.check()
                  const timeline = simpleTimeline(doc, assets)
                  if (timeline && !start.missing) editor.commands.setAuthoring(nodeId, { timeline })
                  await tool.output(blob, label)
                })
        }
      />
      {tool.dialog.error && <FormError>{tool.dialog.error}</FormError>}
    </>
  )
}
