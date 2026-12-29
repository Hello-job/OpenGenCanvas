import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState } from 'react'
import { useStore } from 'zustand'
import { Download, X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useCanvasEditor } from '@/pages/canvas/components/context'
import { useImageNodeTask } from '@/pages/canvas/hooks/use-canvas-image-data'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { hasPinnedHistoryResult } from '@/pages/canvas/editor/image/outputs'
import { VideoPlayer } from './player'

export default function VideoPreviewWorkspace({ nodeId, onClose }: ToolWorkspaceProps) {
  const editor = useCanvasEditor()
  const node = useStore(editor.document, (state) => state.nodes.find((item) => item.id === nodeId))
  const writable = useStore(editor.session, (state) => state.writable)
  const task = useImageNodeTask(editor, nodeId)
  const [asset] = useState(() =>
    !writable &&
    node &&
    task?.status === 'succeeded' &&
    task.kind === 'video' &&
    !hasPinnedHistoryResult(node, task.id)
      ? task.result
      : node?.data.result,
  )
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) onClose()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[100] bg-black/95" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[101] flex flex-col text-sm text-white focus:outline-none"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            document
              .querySelector<HTMLElement>(`.react-flow__node[data-id="${CSS.escape(nodeId)}"]`)
              ?.focus({ preventScroll: true })
          }}
        >
          <header className="flex min-h-16 items-center justify-between gap-3 border-b border-white/10 px-5 py-3">
            <Dialog.Title className="truncate text-sm font-normal">
              {node?.name ?? '视频预览'}
            </Dialog.Title>
            <div className="flex items-center gap-1">
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="下载视频"
                disabled={!asset}
                onClick={() => {
                  if (!asset) return
                  const link = document.createElement('a')
                  link.href = `${asset.url}?download=1`
                  link.download = ''
                  link.click()
                }}
              >
                <Download />
              </IconButton>
              <IconButton
                className="text-white hover:bg-white/10 hover:text-white"
                aria-label="关闭视频预览"
                onClick={onClose}
              >
                <X />
              </IconButton>
            </div>
          </header>
          <div className="min-h-0 flex-1 p-4 sm:p-10">
            {asset?.contentType === 'video/mp4' ? (
              <VideoPlayer src={asset.url} name={node?.name ?? '视频'} controlsVisible />
            ) : (
              <Alert>视频已不可用</Alert>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
