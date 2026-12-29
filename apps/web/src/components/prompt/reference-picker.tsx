import {
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from 'react'
import { Check, ChevronLeft, ChevronRight, ImageIcon, Search, Upload, Video } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Input } from '@opengencanvas/ui/components/ui/input'
import type { VirtualAnchor } from '@opengencanvas/ui/components/ui/beui/popover-position'
import { cn } from '@opengencanvas/ui/lib/utils'

export interface ReferenceChoice {
  id: string
  label: string
  kind: 'image' | 'video'
  thumbnail?: string
  referenced: boolean
  keywords?: string
  issue?: string
}

type Branch = 'image' | 'video' | 'referenced'
const labels = { image: '图片', video: '视频', referenced: '已引用' }

/** Business navigation on the existing Beui/Radix surface; selection rules stay with the caller. */
export function ReferencePicker({
  open,
  anchor,
  query,
  onQueryChange,
  items,
  kinds,
  empty,
  limit,
  layout = 'caret',
  label,
  className,
  onUpload,
  onSelect,
  onClose,
  selectionFooter,
}: {
  open: boolean
  anchor: VirtualAnchor
  query: string
  onQueryChange: (value: string) => void
  items: ReferenceChoice[]
  kinds: ('image' | 'video')[]
  empty: string
  limit?: string
  layout?: 'caret' | 'composer'
  label?: string
  className?: string
  onUpload?: () => void
  selectionFooter?: ReactNode
  onSelect: (id: string) => void
  onClose: (restoreFocus: boolean) => void
}) {
  const id = useId()
  const input = useRef<HTMLInputElement>(null)
  const surface = useRef<HTMLDivElement>(null)
  const [branch, setBranch] = useState<Branch | null>(null)
  const [active, setActive] = useState('')
  const [placement, setPlacement] = useState<'left' | 'right' | 'inside'>('right')
  const [branchHeight, setBranchHeight] = useState(400)
  const lastAnchor = useRef<DOMRect | null>(null)
  const virtualRef = useMemo(
    () => ({
      current: {
        getBoundingClientRect: () => {
          const rect = anchor()
          if (rect) lastAnchor.current = new DOMRect(rect.left, rect.top, rect.width, rect.height)
          return lastAnchor.current ?? new DOMRect(0, 0, 1, 1)
        },
      },
    }),
    [anchor],
  )
  const search = query.trim().toLocaleLowerCase()
  const matches = items.filter((item) =>
    `${item.label} ${item.keywords ?? ''}`.toLocaleLowerCase().includes(search),
  )
  const referenced = matches.filter((item) => item.referenced)
  const composer = layout === 'composer'
  const rootItems = composer || search ? matches : referenced.slice(0, 12)
  const branches: Branch[] =
    composer || search ? [] : [...(referenced.length > 12 ? ['referenced' as const] : []), ...kinds]
  const childItems =
    branch === 'referenced' ? referenced : matches.filter((item) => item.kind === branch)
  const options = branch ? childItems : rootItems
  const keys = [
    ...options.filter((item) => !item.issue).map((item) => item.id),
    ...(!branch ? branches.map((kind) => `category:${kind}`) : []),
    ...(composer && onUpload ? ['action:upload'] : []),
  ]
  const selected = keys.includes(active) ? active : keys[0]
  const listId = `${id}-${branch ?? 'root'}`

  useLayoutEffect(() => {
    if (!open) {
      setBranch(null)
      setActive('')
      return
    }
    if (composer) return
    let frame = 0
    const update = () => {
      const rect = surface.current?.getBoundingClientRect()
      if (rect) {
        setBranchHeight(Math.max(80, Math.min(400, window.innerHeight - rect.top - 8)))
        setPlacement(
          window.innerWidth < 424
            ? 'inside'
            : rect.right + 208 <= window.innerWidth
              ? 'right'
              : rect.left >= 208
                ? 'left'
                : 'inside',
        )
      }
      frame = requestAnimationFrame(update)
    }
    update()
    return () => cancelAnimationFrame(frame)
  }, [open, composer])
  useLayoutEffect(() => {
    if (open && selected)
      document.getElementById(`${listId}-option-${selected}`)?.scrollIntoView({ block: 'nearest' })
  }, [open, selected, listId])

  const enter = (key: string) => {
    if (key === 'action:upload') onUpload?.()
    else if (key.startsWith('category:')) {
      setBranch(key.slice(9) as Branch)
      setActive('')
    } else if (items.some((item) => item.id === key && !item.issue)) onSelect(key)
  }
  const back = () => {
    setActive(branch ? `category:${branch}` : '')
    setBranch(null)
  }
  const keyDown = (event: KeyboardEvent) => {
    if (selectionFooter && event.target !== input.current) return
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return
    if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
      event.preventDefault()
      const index = keys.indexOf(selected)
      setActive(
        event.key === 'Home'
          ? keys[0]
          : event.key === 'End'
            ? keys.at(-1)!
            : (keys[(index + (event.key === 'ArrowDown' ? 1 : -1) + keys.length) % keys.length] ??
              ''),
      )
    } else if (event.key === 'Enter' && selected) {
      event.preventDefault()
      enter(selected)
    } else if (event.key === 'ArrowRight' && selected?.startsWith('category:') && !branch) {
      event.preventDefault()
      enter(selected)
    } else if (event.key === 'ArrowLeft' && branch) {
      event.preventDefault()
      back()
    } else if (event.key === 'Tab' && !selectionFooter) onClose(false)
  }
  const rows = (choices: ReferenceChoice[], scope: string) => (
    <div
      role="listbox"
      id={`${id}-${scope}`}
      aria-label={scope === 'root' ? '引用资源' : labels[scope as Branch]}
      className={cn('min-h-0 overflow-y-auto py-1', !selectionFooter && 'px-1')}
    >
      {choices.map((item) => (
        <Tooltip key={item.id} content={item.issue} side="right">
          <Button
            role="option"
            id={`${id}-${scope}-option-${item.id}`}
            aria-selected={selected === item.id && scope === (branch ?? 'root')}
            aria-disabled={!!item.issue}
            tabIndex={-1}
            variant="ghost"
            pressScale={1}
            onPointerEnter={() => {
              if (scope === 'root') setBranch(null)
            }}
            onPointerMove={() => !item.issue && setActive(item.id)}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => !item.issue && onSelect(item.id)}
            className={cn(
              'flex w-full items-center justify-start gap-2 rounded-lg px-2 text-sm',
              composer ? 'h-10 text-foreground' : 'h-9',
              item.issue
                ? 'opacity-40'
                : selected === item.id && scope === (branch ?? 'root') && 'bg-contrast/10',
            )}
          >
            {item.thumbnail ? (
              <img
                src={item.thumbnail}
                alt=""
                className={cn('shrink-0 rounded object-cover', composer ? 'size-7' : 'size-5')}
              />
            ) : item.kind === 'video' ? (
              <Video className="size-3.5 shrink-0" />
            ) : (
              <ImageIcon className="size-3.5 shrink-0" />
            )}
            <span className="truncate" title={item.label}>
              {item.label}
            </span>
            {selectionFooter && item.referenced && (
              <Check className="ml-auto size-3.5 shrink-0 text-foreground" />
            )}
          </Button>
        </Tooltip>
      ))}
      {scope === 'root' && branches.length > 0 && (
        <p className="px-2 pt-2 pb-1 text-sm text-soft">素材引用</p>
      )}
      {scope === 'root' &&
        branches.map((kind) => (
          <Button
            key={kind}
            role="option"
            id={`${id}-root-option-category:${kind}`}
            aria-selected={branch === kind || selected === `category:${kind}`}
            tabIndex={-1}
            variant="ghost"
            pressScale={1}
            onPointerEnter={(event) => {
              if (event.pointerType === 'mouse') {
                setBranch(kind)
                setActive('')
              }
            }}
            onMouseDown={(event) => event.preventDefault()}
            onClick={() => enter(`category:${kind}`)}
            className={cn(
              'flex h-9 w-full items-center justify-start gap-2 rounded-lg px-2 text-sm',
              (branch === kind || selected === `category:${kind}`) && 'bg-contrast/10',
            )}
          >
            {kind === 'video' ? <Video className="size-3.5" /> : <ImageIcon className="size-3.5" />}
            {kind === 'referenced' ? '更多' : labels[kind]}
            <ChevronRight className="ml-auto size-3.5" />
          </Button>
        ))}
      {!choices.length && (scope !== 'root' || !branches.length) && (
        <p className="px-2 py-3 text-sm text-soft">{empty}</p>
      )}
      {composer && onUpload && (
        <Button
          role="option"
          id={`${id}-root-option-action:upload`}
          aria-selected={selected === 'action:upload'}
          tabIndex={-1}
          variant="ghost"
          pressScale={1}
          onPointerMove={() => setActive('action:upload')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={onUpload}
          className={cn(
            'flex h-10 w-full items-center justify-start gap-2 rounded-lg px-2 text-sm',
            selected === 'action:upload' && 'bg-contrast/10',
          )}
        >
          <span className="grid size-7 shrink-0 place-items-center">
            <Upload className="size-3.5" />
          </span>
          上传图片
        </Button>
      )}
    </div>
  )
  return (
    <Popover.Root
      open={open}
      onOpenChange={(value) => {
        if (!value) onClose(false)
      }}
    >
      <Popover.Anchor virtualRef={virtualRef} />
      <Popover.Portal>
        <Popover.Content
          ref={surface}
          cornerRadius={selectionFooter ? 'menu' : undefined}
          side={composer ? 'top' : 'bottom'}
          align="start"
          sideOffset={composer ? 8 : 6}
          collisionPadding={composer ? 12 : 8}
          updatePositionStrategy="always"
          onOpenAutoFocus={(event) => {
            event.preventDefault()
            input.current?.focus()
          }}
          onCloseAutoFocus={(event) => event.preventDefault()}
          onEscapeKeyDown={(event) => {
            event.preventDefault()
            if (branch) back()
            else onClose(true)
          }}
          onKeyDown={keyDown}
          aria-label={label ?? (composer ? '引用图片' : '引用资源')}
          className={cn(
            'relative z-[9999]',
            composer
              ? 'w-[var(--radix-popover-trigger-width)] max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] bg-popover p-2'
              : 'w-[200px] max-w-[calc(100vw-16px)] rounded-[var(--radius-dialog)] border border-border bg-popover shadow-panel',
            className,
          )}
        >
          <div className="flex max-h-[min(400px,var(--radix-popover-content-available-height))] flex-col">
            <div className={cn('relative shrink-0', !selectionFooter && 'm-1.5')}>
              <Search
                className={cn(
                  'pointer-events-none absolute top-1/2 size-3.5 -translate-y-1/2 text-soft',
                  composer ? 'right-2.5' : 'left-2.5',
                )}
              />
              <Input
                ref={input}
                role="combobox"
                aria-label="搜索引用资源"
                aria-autocomplete="list"
                aria-expanded={open}
                aria-controls={listId}
                aria-activedescendant={selected ? `${listId}-option-${selected}` : undefined}
                value={query}
                onChange={(event) => {
                  onQueryChange(event.target.value)
                  setBranch(null)
                  setActive('')
                }}
                placeholder={composer && !label ? '引用图片' : '搜索'}
                className={cn(
                  'h-9 w-full rounded-lg bg-transparent py-0 text-sm focus-visible:outline-none',
                  composer ? 'border-0 pr-8 pl-2 placeholder:text-foreground' : 'pl-8',
                  selectionFooter && 'h-8 placeholder:text-muted-foreground',
                )}
              />
            </div>
            {!composer && !search && referenced.length > 0 && (
              <p className="px-3 py-1 text-sm text-soft">已引用</p>
            )}
            {rows(rootItems, 'root')}
            {(selectionFooter || (limit && !composer)) && (
              <div
                className={cn(
                  'shrink-0 border-t border-line text-soft',
                  selectionFooter
                    ? 'flex items-center gap-2 pt-2 pl-2 text-xs'
                    : 'px-3 py-2 text-sm',
                )}
              >
                {limit && (
                  <span role="status" aria-label="模型引用上限" className="tabular-nums">
                    {limit}
                  </span>
                )}
                {selectionFooter}
              </div>
            )}
          </div>
          {branch && (
            <div
              style={{ maxHeight: branchHeight }}
              className={cn(
                'absolute top-0 flex w-[200px] flex-col rounded-2xl border border-line bg-surface shadow-panel',
                placement === 'right'
                  ? 'left-[calc(100%+4px)]'
                  : placement === 'left'
                    ? 'right-[calc(100%+4px)]'
                    : 'inset-x-0 z-10',
              )}
            >
              <Button
                variant="ghost"
                tabIndex={-1}
                onClick={back}
                className="m-1 flex h-8 shrink-0 items-center justify-start gap-2 px-2 text-sm"
              >
                <ChevronLeft className="size-3.5" />
                {labels[branch]}
              </Button>
              {rows(childItems, branch)}
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
