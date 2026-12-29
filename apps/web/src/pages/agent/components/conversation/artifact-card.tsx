import { PersistenceContext } from '@/pages/canvas/components/context'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useQuery } from '@tanstack/react-query'
import { useContext, useState } from 'react'
import { ChevronRight, Copy, Download, FileText, Pencil, X } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { getAgentArtifact } from '@/pages/agent/services/agent'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { AgentMarkdown } from '@/pages/agent/components/conversation/agent-markdown'

export function ArtifactCard({
  id,
  userId,
  disabled,
  onRevise,
}: {
  id: string
  userId: string
  disabled: boolean
  onRevise: (id: string) => void
}) {
  const canvasId = useContext(PersistenceContext)?.controller.canvasId
  const artifact = useQuery({
    queryKey: ['agent-artifact', userId, id, canvasId],
    queryFn: () => getAgentArtifact(id, canvasId),
    retry: false,
  })
  const [feedback, setFeedback] = useState('')
  const [open, setOpen] = useState(false)
  const value = artifact.data
  return (
    <section className="my-3 text-sm" aria-label="已保存草稿">
      {artifact.isPending && <p role="status">读取草稿…</p>}
      {artifact.isError && (
        <FormError>
          {artifact.error.message}{' '}
          <Button variant="ghost" size="sm" onClick={() => void artifact.refetch()}>
            重试
          </Button>
        </FormError>
      )}
      {value && (
        <Dialog.Root
          open={open}
          onOpenChange={(next) => {
            setOpen(next)
            setFeedback('')
          }}
        >
          <Dialog.Trigger asChild>
            <Button
              variant="outline"
              pressScale={1}
              className="h-auto min-h-11 w-full justify-start gap-3 px-3 py-2 text-left"
              aria-label={`查看草稿：${value.title}`}
            >
              <FileText className="size-3.5 shrink-0 text-soft" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium">{value.title}</span>
              <ChevronRight className="size-3.5 shrink-0 text-soft" aria-hidden="true" />
            </Button>
          </Dialog.Trigger>
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-[1200] bg-black/60" />
            <Dialog.Content
              aria-describedby={undefined}
              className="fixed top-1/2 left-1/2 z-[1201] flex max-h-[85dvh] w-[calc(100vw-2rem)] max-w-3xl -translate-x-1/2 -translate-y-1/2 flex-col overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover text-foreground shadow-panel"
            >
              <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-line px-4 py-3">
                <Dialog.Title className="min-w-0 flex-[1_1_16rem] font-medium wrap-anywhere">
                  {value.title}
                </Dialog.Title>
                <div className="ml-auto flex items-center gap-1">
                  <IconButton
                    aria-label="复制草稿"
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(value.content)
                        setFeedback('已复制')
                      } catch {
                        setFeedback('复制失败，请选择正文复制')
                      }
                    }}
                  >
                    <Copy />
                  </IconButton>
                  <IconButton
                    aria-label="下载草稿"
                    onClick={() => {
                      const url = URL.createObjectURL(
                        new Blob([value.content], { type: 'text/markdown;charset=utf-8' }),
                      )
                      const link = document.createElement('a')
                      link.href = url
                      link.download = `${value.title.replace(/[^\p{L}\p{N}\s_-]/gu, '').slice(0, 80) || 'draft'}.md`
                      link.click()
                      setTimeout(() => URL.revokeObjectURL(url), 1000)
                    }}
                  >
                    <Download />
                  </IconButton>
                  <IconButton
                    aria-label="继续修改草稿"
                    disabled={disabled}
                    onClick={() => {
                      setOpen(false)
                      onRevise(id)
                    }}
                  >
                    <Pencil />
                  </IconButton>
                  <Dialog.Close asChild>
                    <IconButton aria-label="关闭草稿">
                      <X />
                    </IconButton>
                  </Dialog.Close>
                </div>
              </div>
              <div className="min-h-0 overflow-y-auto overscroll-contain px-5 py-5 wrap-anywhere sm:px-8 sm:py-6">
                <AgentMarkdown>{value.content}</AgentMarkdown>
              </div>
              {feedback && (
                <p role="status" className="shrink-0 border-t border-line px-4 py-2 text-soft">
                  {feedback}
                </p>
              )}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
    </section>
  )
}
