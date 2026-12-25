import { useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { MapPin, Plus, Smile, X } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import * as Dialog from '@openmera/ui/components/ui/dialog'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { getModel } from '@openmera/client/lib/models/parameters'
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
import { referenceIssue } from '@/pages/canvas/editor/prompt'
import { uploadCanvasMedia } from '@/services/api/media-assets'
import type { MediaAsset } from '@/types/media'
import { attachReference, referenceCapacity } from './attach'
import { ReferenceMark, type InsertMark } from './mark'
import { CharacterPicker } from './characters'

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
  const [panel, setPanel] = useState<'characters' | 'mark'>()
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

  async function run(task: (signal: AbortSignal) => Promise<void>) {
    if (locked || pending.current) return
    const abort = new AbortController()
    pending.current = abort
    setBusy(true)
    setError('')
    try {
      await task(abort.signal)
      if (!abort.signal.aborted) setPanel(undefined)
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
  async function character(
    name: string,
    url: string,
    asset: MediaAsset | undefined,
    signal: AbortSignal,
  ) {
    const { state, model: current } = referenceCapacity(editor, node.id, 'image')
    if (asset) {
      const source = state.nodes.find(
        (n) => n.type === 'image' && !n.data.layerComposition && n.data.result?.id === asset.id,
      )
      if (source) {
        const issue = referenceIssue(state, node.id, source, current)
        if (issue) throw new Error(issue)
        editor.commands.connect(source.id, node.id)
      } else {
        attachReference(editor, node.id, {
          id: crypto.randomUUID(),
          type: 'image',
          schemaVersion: 1,
          name,
          position: node.position,
          data: { text: '', prompt: '', result: asset },
        })
      }
      return
    }
    const response = await fetch(url, { signal, credentials: 'same-origin' })
    if (!response.ok) throw new Error(t.failed)
    const blob = await response.blob()
    if (editor.read().hydration !== state.hydration) throw new Error(t.unavailable)
    await upload(new File([blob], name + '.webp', { type: blob.type }), signal)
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
        onClick={() => setPanel('mark')}
      >
        <MapPin size={13} />
        {t.mark}
      </Button>
      <Button
        variant="ghost"
        size="sm"
        className={buttonClass}
        disabled={locked || !model?.maxImages}
        onClick={() => setPanel('characters')}
      >
        <Smile size={13} />
        {t.characters}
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
          void run(async (signal) => {
            for (const file of files) await upload(file, signal)
          })
        }}
      />
      <FormError>{error}</FormError>
      {panel && (
        <Dialog.Root
          open
          onOpenChange={(open) => {
            if (!open) setPanel(undefined)
          }}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="z-[1500] bg-black/60" />
            <Dialog.Content
              aria-describedby={undefined}
              data-canvas-controls
              className="nodrag nopan nowheel fixed inset-x-3 top-[8dvh] z-[1501] mx-auto grid max-h-[84dvh] max-w-2xl gap-3 overflow-y-auto rounded-[var(--radius-dialog)] border border-line bg-popover p-4 text-foreground shadow-panel"
              onKeyDown={(e) => e.stopPropagation()}
            >
              <header className="flex items-center justify-between">
                <Dialog.Title>{t[panel]}</Dialog.Title>
                <Dialog.Close asChild>
                  <IconButton size="icon" variant="ghost" aria-label={t.close}>
                    <X size={16} />
                  </IconButton>
                </Dialog.Close>
              </header>
              {panel === 'mark' ? (
                <ReferenceMark
                  node={node}
                  model={model}
                  disabled={locked}
                  insertMark={(id, value) => {
                    if (!editor.canEditNode(node.id)) return
                    insertMark(id, value)
                    setPanel(undefined)
                  }}
                />
              ) : (
                <CharacterPicker
                  disabled={locked}
                  choose={(name, url, asset) =>
                    void run((signal) => character(name, url, asset, signal))
                  }
                />
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </>
  )
}
