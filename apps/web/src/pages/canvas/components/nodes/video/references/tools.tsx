import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { MapPin, Plus, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { getModel } from '@opengencanvas/client/lib/models/parameters'
import { videoReferences as t } from '@/i18n/messages/video-references'
import {
  PersistenceContext,
  useCanvasEditor,
  useCanvasNodeWritable,
} from '@/pages/canvas/components/context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { validateMediaFile } from '@/pages/canvas/editor/media/files'
import { createMediaUploadOperation } from '@/pages/canvas/editor/media/upload-operation'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import { attachReference, referenceCapacity } from './attach'
import { ReferenceMark, type InsertMark } from './mark'

type Props = {
  node: CanvasNode
  canvasAction: ReactNode
  insertMark: InsertMark
  disabled: boolean
}
const buttonClass =
  'h-6 shrink-0 gap-1 rounded-lg bg-contrast/5 px-2 text-xs font-normal text-soft hover:bg-surface-hover'

export function VideoReferenceTools({ node, canvasAction, insertMark, disabled }: Props) {
  const editor = useCanvasEditor()
  const writable = useCanvasNodeWritable(node.id)
  const persistence = useContext(PersistenceContext)
  const model = getModel(node.data.generation?.modelId, useCanvasModels(editor).catalog)
  const [markOpen, setMarkOpen] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  const pending = useRef<AbortController | null>(null)
  useEffect(
    () => () => {
      pending.current?.abort()
      pending.current = null
    },
    [node.id],
  )
  const mode = node.data.authoring?.videoMode
  const locked = disabled || !writable || busy || !model?.canGenerate || mode === 'final'
  const accept = [
    model?.maxImages && 'image/png,image/jpeg,image/webp',
    mode !== 'frames' && model?.maxVideos && 'video/*,.mp4,.mov,.webm,.mkv,.m4v',
    mode !== 'frames' && model?.supportsAudioReference && 'audio/mpeg,audio/wav,.mp3,.wav',
  ]
    .filter(Boolean)
    .join(',')

  async function uploadFiles(files: File[]) {
    if (locked || pending.current || !files.length) return
    const abort = new AbortController()
    pending.current = abort
    setBusy(true)
    setError('')
    try {
      for (const file of files) await upload(file, abort.signal)
    } catch (cause) {
      if (!abort.signal.aborted) setError(cause instanceof Error ? cause.message : t.failed)
    } finally {
      if (pending.current === abort) {
        pending.current = null
        setBusy(false)
      }
    }
  }
  async function upload(file: File, signal: AbortSignal) {
    signal.throwIfAborted()
    if (!persistence) throw new Error(t.unavailable)
    referenceCapacity(editor, node.id, validateMediaFile(file))
    const op = createMediaUploadOperation(
      editor,
      persistence.controller,
      file,
      node.position,
      uploadCanvasMedia,
      undefined,
      undefined,
      (child) => attachReference(editor, node.id, child),
    )
    signal.addEventListener('abort', op.dispose, { once: true })
    try {
      await op.run()
    } finally {
      signal.removeEventListener('abort', op.dispose)
      op.dispose()
    }
  }

  return (
    <>
      <Button
        variant="ghost"
        size="sm"
        className={buttonClass}
        disabled={locked || !persistence || !accept}
        onClick={() => input.current?.click()}
      >
        <Plus size={13} />
        {busy ? t.uploading : t.upload}
      </Button>
      {canvasAction}
      <Button
        variant="ghost"
        size="sm"
        className={buttonClass}
        disabled={locked || !model?.maxImages}
        onClick={() => setMarkOpen(true)}
      >
        <MapPin size={13} />
        {t.mark}
      </Button>
      <input
        hidden
        type="file"
        ref={input}
        multiple
        accept={accept}
        onChange={(e) => {
          const files = Array.from(e.currentTarget.files ?? [])
          e.currentTarget.value = ''
          void uploadFiles(files)
        }}
      />
      <FormError>{error}</FormError>
      {markOpen && (
        <Dialog.Root open onOpenChange={setMarkOpen}>
          <Dialog.Portal>
            <Dialog.Overlay className="z-[1500] bg-black/60" />
            <Dialog.Content
              aria-describedby={undefined}
              data-canvas-controls
              className="nodrag nopan nowheel fixed inset-x-3 top-[8dvh] z-[1501] mx-auto grid max-h-[84dvh] max-w-2xl gap-3 overflow-y-auto rounded-[var(--radius-dialog)] border border-line bg-popover p-4 text-foreground shadow-panel"
              onKeyDown={(e) => e.stopPropagation()}
            >
              <header className="flex items-center justify-between">
                <Dialog.Title>{t.mark}</Dialog.Title>
                <Dialog.Close asChild>
                  <IconButton size="icon" variant="ghost" aria-label={t.close}>
                    <X size={16} />
                  </IconButton>
                </Dialog.Close>
              </header>
              <ReferenceMark
                node={node}
                model={model}
                disabled={locked}
                insertMark={(id, value) => {
                  if (!editor.canEditNode(node.id)) return
                  insertMark(id, value)
                  setMarkOpen(false)
                }}
              />
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  )
}
