import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { IconButton } from '@openmera/ui/components/ui/button'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { MenuList } from '@openmera/ui/components/ui/beui/menu-list'
import { ThemeSetting } from '@openmera/ui/components/theme-switcher'
import { useContext, useState } from 'react'
import { useStore } from 'zustand'
import { Link, useNavigate, useParams, useSearch } from '@tanstack/react-router'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import { ArrowLeft, MoreHorizontal } from 'lucide-react'
import { PersistenceContext, useCanvasEditor } from './context'
import { canvasMessages } from '@/i18n/messages/canvas'
import type { SaveStatus } from '@/pages/canvas/editor/save-controller'

const labels: Record<SaveStatus['mode'], string> = {
  loading: '加载中…',
  saved: '已保存',
  saving: '保存中…',
  draft: '待保存',
  error: '保存失败',
  readonly: '只读',
  conflict: '草稿冲突',
}
export function CanvasSaveControls({
  crewVisible,
  toggleCrew,
}: {
  crewVisible?: boolean
  toggleCrew?: () => void
}) {
  const confirmAction = useAppConfirmation()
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
    canEdit = useStore(store.session, (s) => s.canEdit),
    collaboration = useStore(store.session, (s) => s.collaboration)
  const navigate = useNavigate(),
    [error, setError] = useState(''),
    [busy, setBusy] = useState(false)
  if (!persistence) return null
  const { controller, status } = persistence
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
      <div className="absolute top-4 left-4 flex h-10 max-w-[calc(100vw-32px)] items-center gap-2 rounded-[var(--radius-navigation)] border border-border bg-surface-dim px-1 text-sm">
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
            className="grid size-8 shrink-0 place-items-center rounded-[var(--radius-control)] transition-colors hover:bg-contrast/5"
          >
            <ArrowLeft size={14} />
          </Link>
        </Tooltip>
        <input
          aria-label="画布名称"
          maxLength={200}
          readOnly={!writable}
          value={name}
          onChange={(e) => store.commands.setName(e.target.value)}
          onBlur={() => store.commands.setName(name.trim() || '未命名画布')}
          className="h-8 w-[min(180px,28vw)] min-w-12 rounded-[var(--radius-control)] border border-transparent bg-transparent px-1 outline-none focus:border-border"
        />
        <Tooltip content={status.message || null}>
          <span
            role="status"
            className={`shrink-0 text-sm whitespace-nowrap ${status.mode === 'error' || status.mode === 'conflict' ? 'text-warning' : 'text-muted-foreground'}`}
          >
            {labels[status.mode]}
          </span>
        </Tooltip>
        <Popover.Root>
          <Popover.Trigger asChild>
            <IconButton aria-label="画布菜单" className="size-8 rounded-[var(--radius-control)]">
              <MoreHorizontal size={14} />
            </IconButton>
          </Popover.Trigger>
          <Popover.Portal>
            <Popover.Content
              sideOffset={8}
              cornerRadius={24}
              className="z-[60] min-w-60 rounded-[var(--radius-dialog)] border border-border bg-popover p-2 text-sm [&_button]:h-8 [&_button]:rounded-[var(--radius-control)] [&_button]:px-2 [&_button]:py-1 [&_button:enabled:hover]:bg-contrast/5"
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
              <div className="mt-1 border-t border-line pt-1">
                <ThemeSetting />
              </div>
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
              onClick={async () => {
                if (collaboration) void controller.renew()
                else if (await confirmAction('在此处编辑？另一个页面将停止保存。'))
                  void controller.renew(true)
              }}
            >
              {collaboration ? '重新连接' : '在此处编辑'}
            </Button>
          )}
          {status.mode === 'readonly' && canEdit && !status.hasRecovery && (
            <Button
              variant="ghost"
              size="sm"
              disabled={busy || !canEdit}
              onClick={() => void copy()}
            >
              复制画布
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
