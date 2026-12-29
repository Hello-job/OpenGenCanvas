import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useId, useLayoutEffect, useRef, useState } from 'react'
import { ScriptPromptDraftContext } from '@/pages/canvas/hooks/use-script-prompt-drafts'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { scriptAssetMentions } from '@/pages/canvas/editor/script/prompt'
import type { ScriptAsset } from '@/types/script'
import { cn } from '@opengencanvas/ui/lib/utils'

export function ScriptTextCell({
  value,
  label,
  onCommit,
  disabled = false,
  maxLength,
  rows = 4,
  assets = [],
  onAsset,
}: {
  value: string
  label: string
  onCommit?: (value: string) => void | boolean
  disabled?: boolean
  maxLength?: number
  rows?: number
  assets?: ScriptAsset[]
  onAsset?: (assetId: string) => void
}) {
  const registry = useContext(ScriptPromptDraftContext)
  const listId = useId()
  const [mention, setMention] = useState<{ start: number; end: number; query: string } | null>(null)
  const [activeMention, setActiveMention] = useState(0)
  const candidates = mention
    ? assets
        .filter((asset) =>
          asset.name.toLocaleLowerCase().includes(mention.query.toLocaleLowerCase()),
        )
        .slice(0, 20)
    : []
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(value)
  const input = useRef<HTMLTextAreaElement>(null)
  const display = useRef<HTMLDivElement>(null)
  const active = useRef(false)
  const composing = useRef(false)
  const started = useRef(value)
  const [conflict, setConflict] = useState(false)
  const touch = useRef<{ id: number; x: number; y: number; time: number } | null>(null)
  const editable = !!onCommit && !disabled
  const visibleRows = Math.max(1, rows)

  useLayoutEffect(() => {
    if (!editing || !editable) return
    input.current?.focus({ preventScroll: true })
    input.current?.select()
  }, [editing, editable])

  const lookup = (text: string, caret: number) => {
    const before = text.slice(0, caret),
      match = /@([^@\s]*)$/.exec(before)
    setMention(
      match && assets.length
        ? { start: before.length - match[0].length, end: caret, query: match[1] }
        : null,
    )
    setActiveMention(0)
  }
  const choose = (asset: ScriptAsset) => {
    if (!mention) return
    const token = `@${asset.name}`
    const next = draft.slice(0, mention.start) + token + draft.slice(mention.end)
    if (maxLength && [...next].length > maxLength) return
    const caret = mention.start + token.length
    setDraft(next)
    setMention(null)
    requestAnimationFrame(() => {
      input.current?.focus({ preventScroll: true })
      input.current?.setSelectionRange(caret, caret)
    })
  }
  const begin = () => {
    if (!editable || active.current) return
    active.current = true
    started.current = value
    setConflict(false)
    setDraft(value)
    setEditing(true)
  }
  const finish = (next: string) => {
    if (!active.current) return true
    if (composing.current) return false
    if (!editable) {
      setConflict(true)
      return false
    }
    if (value !== started.current && next !== value) {
      setConflict(true)
      return false
    }
    active.current = false
    setMention(null)
    try {
      if (editable && next !== value && onCommit?.(next) === false) {
        active.current = true
        return false
      }
      setEditing(false)
      return true
    } catch (error) {
      active.current = true
      throw error
    }
  }
  useLayoutEffect(() =>
    registry?.register(() => {
      try {
        return finish(input.current?.value ?? draft)
      } catch {
        return false
      }
    }),
  )
  const restoreFocus = () => {
    requestAnimationFrame(() => display.current?.focus({ preventScroll: true }))
  }

  return (
    <Popover.Root
      open={editing && !!mention && candidates.length > 0}
      onOpenChange={(open) => !open && setMention(null)}
    >
      <Popover.Anchor asChild>
        <div
          data-script-text-cell="true"
          className="nodrag nopan nowheel min-h-8 min-w-0 rounded-[var(--radius-control)] border border-transparent text-sm focus-within:border-contrast/20"
        >
          {conflict && (
            <Alert className="px-2 py-1">
              {editable
                ? '此字段已更新，按 Esc 保留新值'
                : '当前只读，草稿尚未提交；按 Esc 退出编辑'}
            </Alert>
          )}
          {editing ? (
            <textarea
              ref={input}
              aria-label={label}
              data-script-text-cell="true"
              value={draft}
              readOnly={!editable}
              rows={visibleRows}
              maxLength={maxLength}
              className="tiny-scrollbar block min-h-8 w-full resize-y border-0 bg-transparent px-2 py-1 text-sm leading-5 text-foreground outline-none focus:outline-none"
              onChange={(event) => {
                setDraft(event.currentTarget.value)
                lookup(event.currentTarget.value, event.currentTarget.selectionStart)
              }}
              onCompositionStart={() => {
                composing.current = true
              }}
              onCompositionEnd={(event) => {
                composing.current = false
                setDraft(event.currentTarget.value)
                if (document.activeElement !== event.currentTarget)
                  finish(event.currentTarget.value)
              }}
              onBlur={(event) => finish(event.currentTarget.value)}
              aria-controls={mention && candidates.length ? listId : undefined}
              aria-activedescendant={
                mention && candidates.length ? `${listId}-${activeMention}` : undefined
              }
              onDoubleClick={(event) => event.stopPropagation()}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.nativeEvent.isComposing || event.keyCode === 229) return
                if (mention && candidates.length) {
                  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
                    event.preventDefault()
                    setActiveMention(
                      (index) =>
                        (index + (event.key === 'ArrowDown' ? 1 : candidates.length - 1)) %
                        candidates.length,
                    )
                    return
                  }
                  if (event.key === 'Enter' && !event.shiftKey) {
                    event.preventDefault()
                    choose(candidates[activeMention] ?? candidates[0])
                    return
                  }
                  if (event.key === 'Escape') {
                    event.preventDefault()
                    setMention(null)
                    return
                  }
                }
                if (event.key === 'Escape') {
                  event.preventDefault()
                  active.current = false
                  setConflict(false)
                  setDraft(value)
                  setEditing(false)
                  restoreFocus()
                } else if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault()
                  finish(event.currentTarget.value)
                  restoreFocus()
                }
              }}
            />
          ) : (
            <div
              ref={display}
              role="textbox"
              aria-label={label}
              aria-readonly={!editable}
              aria-multiline="true"
              tabIndex={0}
              title={value || undefined}
              className={cn(
                'tiny-scrollbar min-h-8 cursor-text overflow-auto px-2 py-1 text-sm leading-5 break-words whitespace-pre-wrap outline-none select-text',
                value ? 'text-foreground' : 'text-muted-foreground',
              )}
              style={{ maxHeight: visibleRows * 20 + 8 }}
              onDoubleClick={(event) => {
                event.stopPropagation()
                begin()
              }}
              onKeyDown={(event) => {
                event.stopPropagation()
                if (event.key !== 'Enter' || event.nativeEvent.isComposing) return
                event.preventDefault()
                begin()
              }}
              onPointerDown={(event) => {
                if (event.pointerType !== 'touch') return
                event.stopPropagation()
                touch.current = {
                  id: event.pointerId,
                  x: event.clientX,
                  y: event.clientY,
                  time: event.timeStamp,
                }
              }}
              onPointerCancel={() => {
                touch.current = null
              }}
              onPointerUp={(event) => {
                const start = touch.current
                touch.current = null
                if (
                  event.pointerType === 'touch' &&
                  start?.id === event.pointerId &&
                  event.timeStamp - start.time < 500 &&
                  Math.hypot(event.clientX - start.x, event.clientY - start.y) < 8
                ) {
                  event.stopPropagation()
                  begin()
                }
              }}
            >
              {value && assets.length
                ? scriptAssetMentions(value, assets).map((part, index) => {
                    if (part.type === 'text') return <span key={index}>{part.text}</span>
                    const asset = assets.find((item) => item.id === part.nodeId)
                    if (!onAsset)
                      return (
                        <span
                          key={index}
                          className="inline rounded bg-contrast/10 px-1 font-medium"
                        >
                          @{asset?.name}
                        </span>
                      )
                    return (
                      <button
                        key={index}
                        type="button"
                        className="inline-flex min-h-8 items-center rounded bg-contrast/10 px-1 font-medium"
                        aria-label={`查看资产 ${asset?.name ?? ''}`}
                        onClick={(event) => {
                          event.stopPropagation()
                          onAsset?.(part.nodeId)
                        }}
                        onDoubleClick={(event) => event.stopPropagation()}
                      >
                        @{asset?.name}
                      </button>
                    )
                  })
                : value || '—'}
            </div>
          )}
        </div>
      </Popover.Anchor>
      <Popover.Portal>
        <Popover.Content
          sideOffset={4}
          align="start"
          className="z-[1500] w-60 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
          onOpenAutoFocus={(event) => event.preventDefault()}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onInteractOutside={(event) => {
            if (event.target === input.current) event.preventDefault()
          }}
        >
          <div id={listId} role="listbox" aria-label="提及资产" className="max-h-60 overflow-auto">
            {candidates.map((asset, index) => (
              <Button
                key={asset.id}
                id={`${listId}-${index}`}
                role="option"
                aria-selected={index === activeMention}
                size="sm"
                variant="ghost"
                className={cn('w-full justify-start', index === activeMention && 'bg-contrast/10')}
                onPointerDown={(event) => event.preventDefault()}
                onClick={() => choose(asset)}
              >
                <span className="truncate">@{asset.name}</span>
              </Button>
            ))}
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
