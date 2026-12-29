import { useEffect, useState } from 'react'
import { CreationVersionDetail } from '@/components/media/image-creations/creation-version-detail'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useQueryClient } from '@tanstack/react-query'
import { X } from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'
import { useImageCreationEditor } from '@/lib/image-creations'
import { CreationEditorForm } from '../generation/creation-editor-form'
import { ProductExamples } from '@/pages/tools/product-set'

export function TemplateReplicaDialog({
  template,
  userId,
  scopeId,
  writable,
  onClose,
}: {
  template: ImageTemplate
  userId: string
  scopeId: string
  writable: boolean
  onClose: () => void
}) {
  const editor = useImageCreationEditor(
    userId,
    scopeId,
    writable,
    template.id,
    `replica:${template.id}`,
  )
  const [pane, setPane] = useState<'examples' | 'result' | 'edit'>('examples')
  const client = useQueryClient()
  useEffect(() => {
    if (!editor.submission.result?.creationId) return
    setPane('result')
    void client.invalidateQueries({ queryKey: ['image-creations', userId, scopeId] })
    void client.invalidateQueries({
      queryKey: ['image-creation', userId, scopeId, editor.submission.result.creationId],
    })
  }, [client, userId, scopeId, editor.submission.result])
  async function close() {
    if (editor.busy || editor.draft.status === '保存中') return
    onClose()
  }
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/65" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-2 z-50 mx-auto flex max-w-5xl flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-sm sm:inset-8"
        >
          <div className="flex items-center gap-3 border-b border-line px-4 py-2">
            <Dialog.Title className="mr-auto font-medium">复刻 · {template.name}</Dialog.Title>
            {editor.template?.revision !== editor.raw.creation?.templateRevision &&
              editor.template && (
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={editor.busy || !!editor.submission.pending}
                  onClick={() => editor.applyTemplate(template)}
                >
                  应用当前修订
                </Button>
              )}
            {editor.creationId && writable && (
              <Button
                size="sm"
                variant="ghost"
                disabled={editor.busy || !!editor.submission.pending || !editor.draft.ready}
                onClick={async () => {
                  editor.newCreation(template.id)
                  setPane('examples')
                }}
              >
                新建复刻
              </Button>
            )}
            {editor.creationId && pane !== 'result' && (
              <Button
                size="sm"
                variant="secondary"
                className={cn(pane === 'edit' && 'md:hidden')}
                onClick={() => setPane('result')}
              >
                查看作品
              </Button>
            )}
            <IconButton
              aria-label="关闭复刻"
              disabled={editor.busy || editor.draft.status === '保存中'}
              onClick={() => void close()}
            >
              <X />
            </IconButton>
          </div>
          <div className="grid min-h-0 flex-1 md:grid-cols-[minmax(20rem,24rem)_minmax(0,1fr)]">
            <div
              className={cn(
                'min-h-0 overflow-y-auto bg-sidebar',
                pane === 'result' && editor.creationId && 'hidden md:block',
              )}
            >
              <CreationEditorForm editor={editor} userId={userId} scopeId={scopeId} replica />
            </div>
            {pane !== 'examples' && editor.creationId ? (
              <div
                className={cn(
                  'min-h-0 min-w-0 flex-col md:flex',
                  pane === 'edit' ? 'hidden' : 'flex',
                )}
              >
                <CreationVersionDetail
                  key={editor.creationId}
                  editor={editor}
                  userId={userId}
                  scopeId={scopeId}
                  backLabel="返回复刻"
                  onBack={() => setPane('examples')}
                  onEdit={() => setPane('edit')}
                />
              </div>
            ) : (
              <div className="hidden min-h-0 flex-col md:flex">
                {template.productTool && <ProductExamples tool={template.productTool} />}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
