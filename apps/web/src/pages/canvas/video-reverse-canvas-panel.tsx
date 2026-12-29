import { useEffect, useState } from 'react'
import { useNavigate } from '@tanstack/react-router'
import { useStore } from 'zustand'
import { ChevronDown, ChevronUp, ScanEye } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { VideoReversePanel } from '@/pages/tools/video-reverse/video-reverse-dialog'
export function VideoReverseCanvasPanel({
  nodeId,
  userId,
  scopeId,
  job,
  writable,
}: {
  nodeId: string
  userId: string
  scopeId: string
  job?: string
  writable: boolean
}) {
  const editor = useCanvasEditor()
  const assetId = useStore(editor.document, (s) => {
    const node = s.nodes.find((n) => n.id === nodeId)
    return node?.type === 'video' ? node.data.result?.id : undefined
  })
  const navigate = useNavigate()
  const [open, setOpen] = useState(true)
  useEffect(() => {
    if (assetId) editor.commands.select(nodeId)
  }, [editor, nodeId, assetId])
  return (
    <aside
      aria-label="提示词反推"
      className="fixed right-3 bottom-20 left-3 z-30 flex max-h-[53dvh] flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-popover p-4 text-sm text-foreground shadow-panel sm:top-16 sm:right-4 sm:bottom-auto sm:left-auto sm:max-h-[calc(100dvh-148px)] sm:w-80"
    >
      <div className="flex items-center justify-between">
        <h2 className="flex items-center gap-2 font-semibold">
          <ScanEye className="size-3.5" />问 AI · 视频反解
        </h2>
        <IconButton
          aria-label={open ? '收起视频反解' : '展开视频反解'}
          aria-expanded={open}
          onClick={() => setOpen(!open)}
        >
          {open ? <ChevronUp /> : <ChevronDown />}
        </IconButton>
      </div>
      <div hidden={!open} className="hidden:hidden flex flex-col gap-3">
        <VideoReversePanel
          {...{ userId, scopeId, job, assetId, writable }}
          readable
          onJob={async (id) => {
            await navigate({
              to: '.',
              search: (prev) => ({ ...prev, reverseJob: id }),
              replace: true,
              ignoreBlocker: true,
            })
          }}
        />
      </div>
    </aside>
  )
}
