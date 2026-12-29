import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useCallback, useId, useRef, useState } from 'react'
import { History, Search } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Input } from '@opengencanvas/ui/components/ui/input'
import type { useAgentWorkspace } from '@/pages/agent/hooks/use-agent-workspace'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useDismiss } from '@opengencanvas/ui/hooks/beui/use-dismiss'

export function AgentHistoryPopover({
  history,
  sessionId,
  disabled,
  onSelect,
}: {
  history: ReturnType<typeof useAgentWorkspace>['sessions']
  sessionId?: string
  disabled: boolean
  onSelect: (id: string) => Promise<boolean>
}) {
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [selecting, setSelecting] = useState(false)
  const [selectionError, setSelectionError] = useState('')
  const contentRef = useRef<HTMLDivElement>(null)
  const triggerRef = useRef<HTMLButtonElement>(null)
  const dismiss = useCallback(() => {
    if (!selecting) setOpen(false)
  }, [selecting])
  const ignoreTrigger = useCallback(
    (target: Element) => Boolean(triggerRef.current?.contains(target)),
    [],
  )
  useDismiss(open, dismiss, contentRef, { escape: false, ignore: ignoreTrigger })
  const headingId = useId()
  const needle = query.trim().toLocaleLowerCase()
  const sessions = (history.data?.pages.flatMap((page) => page.sessions) ?? [])
    .filter((session) => (session.title || '未命名对话').toLocaleLowerCase().includes(needle))
    .sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        if (selecting) return
        setOpen(next)
        if (next) {
          setQuery('')
          setSelectionError('')
        }
      }}
    >
      <Popover.Trigger asChild>
        <IconButton ref={triggerRef} aria-label="历史对话" disabled={disabled || selecting}>
          <History />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={contentRef}
          side="bottom"
          align="end"
          sideOffset={8}
          collisionPadding={12}
          aria-labelledby={headingId}
          className="z-[110] flex max-h-[var(--radix-popover-content-available-height)] w-[min(360px,calc(100vw-24px))] flex-col gap-3 overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-foreground shadow-panel"
        >
          <h2 id={headingId} className="shrink-0 px-1 text-sm font-medium">
            历史对话
          </h2>
          <div className="relative shrink-0">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-3 left-3 size-3.5 text-soft"
            />
            <Input
              aria-label="搜索历史对话"
              placeholder="搜索历史对话"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              className="h-10 w-full rounded-[var(--radius-control)] border-transparent bg-accent py-2 pr-3 pl-9 text-sm outline-none focus-visible:border-soft focus-visible:outline-none"
            />
          </div>
          <div className="min-h-0 overflow-y-auto overscroll-contain">
            <ul aria-label="历史对话" className="space-y-1">
              {sessions.map((session) => (
                <li key={session.id}>
                  <Button
                    variant="ghost"
                    disabled={disabled || selecting}
                    aria-current={session.id === sessionId ? 'page' : undefined}
                    title={session.title || '未命名对话'}
                    className={cn(
                      'h-11 w-full justify-between gap-3 rounded-[var(--radius-control)] px-3 text-left',
                      session.id === sessionId &&
                        'bg-surface-hover text-foreground hover:bg-surface-hover',
                    )}
                    onClick={async () => {
                      if (session.id === sessionId) {
                        setOpen(false)
                        return
                      }
                      setSelecting(true)
                      setSelectionError('')
                      try {
                        if (await onSelect(session.id)) setOpen(false)
                      } catch {
                        setSelectionError('切换对话失败，请重试')
                      } finally {
                        setSelecting(false)
                      }
                    }}
                  >
                    <span className="min-w-0 truncate">{session.title || '未命名对话'}</span>
                    <time
                      dateTime={session.updatedAt}
                      title={new Date(session.updatedAt).toLocaleString('zh-CN')}
                      className="shrink-0 text-sm text-soft"
                    >
                      {new Date(session.updatedAt).toLocaleDateString('zh-CN', {
                        month: 'numeric',
                        day: 'numeric',
                      })}
                    </time>
                  </Button>
                </li>
              ))}
            </ul>
            {history.isPending && (
              <p role="status" className="px-3 py-4 text-soft">
                读取历史…
              </p>
            )}
            {!history.isPending && !history.isError && sessions.length === 0 && (
              <p role="status" className="px-3 py-4 text-soft">
                {needle
                  ? history.hasNextPage
                    ? '已加载的对话中没有匹配项'
                    : '没有匹配的对话'
                  : '暂无历史对话'}
              </p>
            )}
            {history.isError && (
              <FormError>
                历史读取失败
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() =>
                    void (history.isFetchNextPageError
                      ? history.fetchNextPage()
                      : history.refetch())
                  }
                >
                  重试
                </Button>
              </FormError>
            )}
            {history.hasNextPage && !history.isError && (
              <Button
                variant="ghost"
                size="sm"
                className="mt-1 w-full"
                disabled={history.isFetching}
                onClick={() => void history.fetchNextPage()}
              >
                {history.isFetchingNextPage ? '读取中…' : '更多历史'}
              </Button>
            )}
            {selectionError && <FormError>{selectionError}</FormError>}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
