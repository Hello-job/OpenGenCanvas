import { TimelineExportStatus } from './timeline-export-status'
import { lazy, Suspense, useContext, useEffect, useMemo, useState } from 'react'
import { useStore } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { Clapperboard } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { videoEditorMessages as copy } from '@/i18n/messages/video-editor'
import {
  formatClock,
  formatTime,
  isMainClip,
  previewDuration,
} from '@/components/video-editor/utils/timeline'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'
import { readDraft, rebindFiles } from '@/pages/tools/video-editor/runtime/drafts'
import { CanvasNodeShell } from '../../canvas-node-shell'
import { PersistenceContext, useCanvasEditor, useCanvasNodeWritable } from '../../context'
import { ActiveToolWorkspaceContext, useToolWorkspace } from '../../tools/workspace-context'
import { videoPolicy } from '../../../editor/nodes/video'
import { timelineDraftKey } from '../../../editor/video/timeline-node'
import { timelineFromInputs, timelineInputs } from '../../../editor/video/timeline'
import { defineNodeView, type NodeViewProps } from '../registry'

const Frame = lazy(async () => ({
  default: (await import('@/components/video-editor/components/preview/edit-preview')).EditPreview,
}))
const noop = () => {}

function useTimelinePreview(nodeId: string) {
  const save = useContext(PersistenceContext)
  const active = useContext(ActiveToolWorkspaceContext)
  const open = active?.id === 'video.timeline' && active.nodeId === nodeId
  const key = save && timelineDraftKey(save.userId, save.controller.canvasId, nodeId)
  const [preview, setPreview] = useState<VideoEditDocument>()
  useEffect(() => {
    if (!key || open) return
    let live = true
    const urls = new Map<string, string>()
    void readDraft(key)
      .then((draft) => {
        if (!live) return
        if (!draft) {
          setPreview(undefined)
          return
        }
        for (const file of draft.files) urls.set(file.id, URL.createObjectURL(file.file))
        setPreview(rebindFiles(draft.doc, urls))
      })
      .catch(() => {
        if (live) setPreview(undefined)
      })
    return () => {
      live = false
      urls.forEach((url) => URL.revokeObjectURL(url))
    }
  }, [key, open])
  return open ? undefined : preview
}

export function TimelineNode(props: NodeViewProps) {
  const { node } = props
  const editor = useCanvasEditor()
  const open = useToolWorkspace()
  const exportStatus = useStore(editor.timelineExports.store, (s) => s.tasks.get(node.id)?.status)
  const writable = useCanvasNodeWritable(node.id)
  const draft = useTimelinePreview(node.id)
  const inputs = useStore(
    editor.document,
    useShallow((state) => timelineInputs(state, node.id)),
  )
  const graph = useMemo(() => timelineFromInputs(node, inputs), [node, inputs])
  const doc = draft ?? graph.project
  const first =
    doc.clips.find(isMainClip) ?? doc.clips.find((c): c is MediaClip => c.kind === 'video')
  const edited =
    first && (graph.connected.has(first.source.id) || first.source.id.startsWith('local:'))
  const cover = edited
    ? first.source
    : (graph.sources.find((s) => s.kind === 'video') ??
      graph.sources.find((s) => s.kind === 'image'))
  const [metadata, setMetadata] = useState<{ url: string; duration: number }>()
  const duration = edited
    ? previewDuration(doc)
    : cover?.duration || (metadata?.url === cover?.url ? metadata?.duration : 0) || 0
  const openEditor = () => {
    if (writable) open('video.timeline', node.id)
  }
  return (
    <CanvasNodeShell {...props}>
      <div
        data-video-editor-node={node.id}
        className="flex h-full flex-col overflow-hidden p-2 text-center text-sm"
        onDoubleClickCapture={(event) => {
          if (event.target instanceof Element && event.target.closest('button')) return
          event.stopPropagation()
          openEditor()
        }}
      >
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden rounded-control">
          {cover && (
            <div
              aria-hidden
              className="pointer-events-none absolute inset-0 bg-black [&_canvas]:size-full [&_canvas]:object-cover"
            >
              {edited ? (
                <Suspense fallback={null}>
                  <Frame
                    doc={doc}
                    time={0}
                    thumbnail
                    playing={false}
                    previewMuted
                    onTime={noop}
                    onStop={noop}
                    onError={noop}
                  />
                </Suspense>
              ) : cover.kind === 'image' ? (
                <img
                  src={cover.url}
                  alt=""
                  loading="lazy"
                  draggable={false}
                  className="size-full object-cover"
                />
              ) : (
                <video
                  key={cover.url}
                  src={cover.url}
                  className="size-full object-cover"
                  muted
                  playsInline
                  preload="metadata"
                  tabIndex={-1}
                  onLoadedMetadata={(e) => {
                    const v = e.currentTarget
                    if (Number.isFinite(v.duration) && v.duration > 0) {
                      setMetadata({ url: cover.url, duration: v.duration })
                      v.currentTime = Math.min(0.05, v.duration / 2)
                    }
                  }}
                />
              )}
              <div className="absolute inset-0 bg-black/55" />
            </div>
          )}
          <div
            className={
              exportStatus === 'running'
                ? 'absolute top-2 right-2'
                : 'relative flex flex-col items-center gap-3'
            }
          >
            {exportStatus !== 'running' && (
              <Clapperboard
                strokeWidth={1.5}
                aria-hidden
                className={cover ? 'size-8 text-white' : 'size-8 text-muted-foreground'}
              />
            )}
            <Button
              size="sm"
              className="nodrag nopan text-sm"
              disabled={!writable}
              onClick={(event) => {
                event.stopPropagation()
                openEditor()
              }}
            >
              {copy.open}
            </Button>
            {!cover && exportStatus !== 'running' && (
              <div className="absolute inset-x-0 top-full mt-3 flex justify-center whitespace-nowrap text-muted-foreground">
                <div>
                  <p>{copy.connectHint}</p>
                  {!!doc.clips.length && (
                    <p className="mt-2 tabular-nums">
                      {copy.summary
                        .replace('{count}', String(doc.clips.length))
                        .replace('{duration}', formatTime(previewDuration(doc)))}
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>
          {exportStatus === 'running' && (
            <div className="relative w-full px-4">
              <TimelineExportStatus nodeId={node.id} />
            </div>
          )}
        </div>
        {exportStatus && exportStatus !== 'running' && (
          <div className="pt-2">
            <TimelineExportStatus nodeId={node.id} />
          </div>
        )}
        {cover && !exportStatus && (
          <div aria-hidden className="flex shrink-0 flex-col gap-1 px-1 pt-2 pb-1">
            <div className="flex h-5 justify-between border-b border-line px-4 text-xs text-muted-foreground tabular-nums">
              {Array.from({ length: 6 }, (_, i) => (
                <span
                  key={i}
                  className="relative pb-1 after:absolute after:bottom-0 after:left-1/2 after:h-1 after:border-l after:border-border-strong"
                >
                  {duration ? (duration < 5 ? formatTime : formatClock)((duration * i) / 5) : '—'}
                </span>
              ))}
            </div>
            <div className="h-3.5 rounded-sm bg-foreground/10" />
            <div className="h-3.5 rounded-sm bg-foreground/10" />
          </div>
        )}
      </div>
    </CanvasNodeShell>
  )
}
export const timelineDefinition = defineNodeView(videoPolicy, {
  label: copy.title,
  Icon: Clapperboard,
  Component: TimelineNode,
})
