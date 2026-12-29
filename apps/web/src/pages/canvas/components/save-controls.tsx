import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { Spinner } from '@opengencanvas/ui/components/ui/spinner'
import { cn } from '@opengencanvas/ui/lib/utils'
import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import {
  ArrowLeft,
  CloudAlert,
  CloudCheck,
  CloudUpload,
  LockKeyhole,
  MoreHorizontal,
} from 'lucide-react'
import { PersistenceContext, useCanvasEditor } from './context'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { SaveStatus } from '@/pages/canvas/editor/save-controller'

const statusIcons = {
  loading: Spinner,
  saved: CloudCheck,
  saving: Spinner,
  draft: CloudUpload,
  error: CloudAlert,
  readonly: LockKeyhole,
  conflict: CloudAlert,
}

function CanvasSaveStatus({ status }: { status: SaveStatus }) {
  const Icon = statusIcons[status.mode]
  return (
    <Tooltip content={status.message || null}>
      <span
        role="status"
        className={cn(
          'flex min-w-21 shrink-0 items-center justify-center gap-1.5 whitespace-nowrap text-muted-foreground',
          status.mode === 'error' && 'text-error',
          status.mode === 'conflict' && 'text-warning',
        )}
      >
        <Icon aria-hidden className="size-3.5" />
        {canvasMessages.saveStatus[status.mode]}
      </span>
    </Tooltip>
  )
}

export function CanvasSaveControls({
  crewVisible,
  toggleCrew,
}: {
  crewVisible?: boolean
  toggleCrew?: () => void
}) {
  const { fromStudio, fromTool, node, category, ask, reverseJob } = useSearch({ strict: false })
  const { canvasId } = useParams({ strict: false })
  const returnToTool = Boolean(fromTool && node && canvasId)
  const returnLabel = returnToTool
    ? '返回工具查看结果'
    : fromStudio
      ? '返回工作室项目'
      : '返回工作台'

  const persistence = useContext(PersistenceContext),
    store = useCanvasEditor(),
    name = useStore(store.document, (s) => s.name),
    writable = useStore(store.session, (s) => s.writable),
    scopeId = useStore(store.session, (s) => s.scopeId),
    canEdit = useStore(store.session, (s) => s.canEdit)
  const navigate = useNavigate(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  if (!persistence) return null
  const { controller, status } = persistence
  const displayName = name.trim() || canvasMessages.untitled
  const copy = async (recovery = false) => {
    setBusy(true)
    setError('')
    try {
      const id = await controller.copy(recovery)
      await navigate({ to: '/canvas/$canvasId', params: { canvasId: id } })
    } catch (e) {
      setError(e instanceof Error ? e.message : '复制失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      <div className="absolute top-4 left-4 flex h-10 max-w-[calc(100vw-32px)] items-center gap-1 rounded-[var(--radius-navigation)] border border-line bg-panel px-1 text-sm shadow-control">
        <Tooltip content={returnLabel}>
          <Link
            to={
              returnToTool
                ? '/ai-tools'
                : fromStudio === 'drama'
                  ? '/drama-studio'
                  : fromStudio === 'marketing'
                    ? '/marketing-studio'
                    : '/workbench'
            }
            search={{
              scopeId: scopeId?.startsWith('team:') ? scopeId : undefined,
              ...(fromStudio && !returnToTool ? { project: canvasId } : {}),
              ...(returnToTool
                ? ask === 'video-reverse'
                  ? { tool: fromTool, category, job: reverseJob }
                  : { tool: fromTool, category, result: canvasId, node }
                : {}),
            }}
            aria-label={returnLabel}
            className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] text-soft transition-colors hover:bg-accent hover:text-foreground motion-reduce:transition-none"
          >
            <ArrowLeft size={14} />
          </Link>
        </Tooltip>
        <div className="relative h-8 max-w-56 min-w-10 font-medium">
          {/* 按失焦后的名称占位，避免点击菜单时按钮因名称回填而移位。 */}
          <span
            aria-hidden
            className="invisible block overflow-hidden border border-transparent px-2 whitespace-pre"
          >
            {displayName}
          </span>
          <input
            aria-label={canvasMessages.canvasName}
            maxLength={200}
            readOnly={!writable}
            value={name}
            onChange={(e) => store.commands.setName(e.target.value)}
            onBlur={() => store.commands.setName(displayName)}
            className={cn(
              'absolute inset-0 size-full rounded-[var(--radius-control)] border border-transparent bg-transparent px-2 text-ellipsis transition-colors outline-none focus:border-border-strong focus:text-clip motion-reduce:transition-none',
              writable && 'hover:bg-accent focus:bg-field',
            )}
          />
        </div>
        <span aria-hidden className="h-4 w-px shrink-0 bg-border" />
        <CanvasSaveStatus status={status} />
        <Popover.Root>
          <Popover.Trigger asChild>
            <IconButton
              aria-label="画布菜单"
              className="size-8 rounded-[var(--radius-control)] text-soft aria-expanded:bg-accent aria-expanded:text-foreground"
            >
              <MoreHorizontal size={14} />
            </IconButton>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={8}
              cornerRadius="menu"
              className="z-[60] min-w-60 border border-border bg-popover p-2 text-sm [&_button]:h-8 [&_button]:rounded-[var(--radius-control)] [&_button]:px-2 [&_button]:py-1 [&_button:enabled:hover]:bg-contrast/5"
            >
              <MenuList
                pillClassName="rounded-[var(--radius-control)]"
                className="[&_button]:w-full [&_button]:justify-start"
              >
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={!writable}
                  onClick={() => void controller.flush().catch((e) => setError(e.message))}
                >
                  立即保存
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || !canEdit}
                  onClick={() => void copy()}
                >
                  复制画布
                </Button>
                {toggleCrew && (
                  <Button variant="ghost" size="sm" onClick={toggleCrew}>
                    {crewVisible ? canvasMessages.crew.hide : canvasMessages.crew.show}
                  </Button>
                )}
              </MenuList>
            </Popover.Content>
          </Popover.Portal>
        </Popover.Root>
      </div>
      {(status.mode === 'readonly' ||
        status.mode === 'conflict' ||
        status.mode === 'error' ||
        error) && (
        <div
          role="status"
          className="absolute top-18 left-4 z-10 flex max-w-[calc(100vw-32px)] flex-wrap items-center gap-3 rounded-xl border border-border bg-surface-dim px-4 py-3 text-sm [&_button]:min-h-8 [&_button]:rounded-[var(--radius-control)] [&_button]:bg-contrast/10 [&_button]:px-3 [&_button]:py-1"
        >
          <span>{error || status.message}</span>
          {status.mode === 'readonly' && canEdit && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void controller.renew()}
            >
              重新连接
            </Button>
          )}
          {status.hasRecovery && canEdit && (
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => void copy(true)}>
              另存草稿副本
            </Button>
          )}
          {status.mode === 'conflict' && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy}
              onClick={() => void controller.useServer().catch((e) => setError(e.message))}
            >
              使用服务器版本
            </Button>
          )}
          {status.mode === 'error' && (
            <Button
              variant="ghost"
              size="sm"
              onClick={() => void controller.flush().catch((e) => setError(e.message))}
            >
              重试保存
            </Button>
          )}
          {error && (
            <Button variant="ghost" size="sm" onClick={() => setError('')}>
              关闭
            </Button>
          )}
        </div>
      )}
    </>
  )
}
