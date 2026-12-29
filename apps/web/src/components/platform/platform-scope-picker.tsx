import { dedicatedImageTools } from '@/lib/image-tool/dedicated-tools'
import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useNavigate, useRouterState } from '@tanstack/react-router'
import { ArrowLeftRight, Check, Plus, UserRound, Users } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useAnimatedSidebar } from '@/components/ui/beui/animated-sidebar'
import { useListbox } from '@opengencanvas/ui/hooks/beui/use-listbox'
import { listScopes } from '@opengencanvas/client/services/api/teams'
import { productTools } from '@opengencanvas/client/lib/product-set/tools'
import { cn } from '@opengencanvas/ui/lib/utils'

import { roleLabels } from '@/constants/team-roles'
export function PlatformScopePicker({
  userId,
  scopeId,
  disabled,
  onSelect,
  onCreateTeam,
  className,
  navigation = false,
}: {
  userId: string
  scopeId: string
  disabled: boolean
  onSelect?: () => void
  onCreateTeam: (trigger: HTMLButtonElement | null) => void
  className?: string
  navigation?: boolean
}) {
  const navigate = useNavigate()
  const trigger = useRef<HTMLButtonElement>(null)
  const imageEntry = useRouterState({
    select: (s) => ('entry' in s.location.search ? s.location.search.entry : undefined),
  })
  const category = useRouterState({ select: (s) => s.location.search.category })
  const toolPath = useRouterState({
    select: (state) =>
      dedicatedImageTools.find((tool) => tool.path === state.location.pathname)?.path ??
      productTools.find((tool) => tool.path === state.location.pathname)?.path ??
      (state.location.pathname === '/marketing-studio' ||
      state.location.pathname === '/drama-studio' ||
      state.location.pathname === '/assets' ||
      state.location.pathname === '/explore' ||
      state.location.pathname === '/canvas' ||
      state.location.pathname === '/canvas/' ||
      state.location.pathname === '/ai-tools' ||
      state.location.pathname === '/tools/product-set' ||
      state.location.pathname === '/tools/video-generator' ||
      state.location.pathname === '/tools/image-remake' ||
      state.location.pathname === '/tools/image-generator'
        ? (state.location.pathname as
            | '/drama-studio'
            | '/marketing-studio'
            | '/assets'
            | '/explore'
            | '/canvas'
            | '/ai-tools'
            | '/tools/product-set'
            | '/tools/image-remake'
            | '/tools/video-generator'
            | '/tools/image-generator')
        : '/workbench'),
  })
  const scopes = useQuery({
    queryKey: ['teams', userId, 'scopes'],
    queryFn: ({ signal }) => listScopes(signal),
    retry: false,
    refetchOnWindowFocus: false,
  })
  const current = scopes.data?.scopes.find((scope) => scope.id === scopeId)
  const ScopeIcon = current?.kind === 'team' ? Users : UserRound
  const label =
    scopes.error?.message ?? current?.name ?? (scopes.isPending ? '正在载入…' : '空间不可用')
  const blocked = disabled || scopes.isPending || scopes.isError
  const [open, setOpen] = useState(false)
  const { isMobile } = useAnimatedSidebar()
  const list = useRef<HTMLDivElement>(null)
  const handingOff = useRef(false)
  const { activeId, onKeyDown } = useListbox({
    open: open && !blocked,
    rows: scopes.data?.scopes.map((scope) => ({ id: scope.id, label: scope.name })) ?? [],
    selected: scopeId,
    list,
  })
  return (
    <Popover.Root
      open={open && !blocked}
      onOpenChange={(next) => {
        handingOff.current = false
        setOpen(next)
      }}
    >
      <Popover.Trigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          disabled={blocked}
          aria-label={`资源空间：${label}`}
          className={cn(
            'h-14 w-full justify-start gap-2.5 px-3',
            navigation && 'h-8 rounded-lg border border-line px-2',
            className,
          )}
        >
          {navigation && current ? (
            <span
              aria-hidden
              className={cn(
                'grid size-5 shrink-0 place-items-center rounded-[4px]',
                current.kind === 'team'
                  ? 'bg-primary text-primary-foreground'
                  : 'bg-secondary text-foreground',
              )}
            >
              {current.kind === 'personal' ? (
                <UserRound className="size-3.5" />
              ) : (
                Array.from(current.name.trim())[0] || <Users className="size-3.5" />
              )}
            </span>
          ) : (
            <ScopeIcon className="size-3.5 shrink-0" aria-hidden />
          )}
          <span className="min-w-0 flex-1 text-left">
            <span className="block truncate font-medium">{label}</span>
            {!navigation && current?.kind === 'team' && (
              <span className="block text-muted-foreground">{roleLabels[current.role]}</span>
            )}
          </span>
          <ArrowLeftRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          side={navigation ? 'bottom' : isMobile ? 'top' : 'right'}
          align="start"
          alignOffset={navigation || isMobile ? 0 : -80}
          sideOffset={navigation || isMobile ? 8 : 24}
          collisionPadding={12}
          aria-label="切换账号"
          onCloseAutoFocus={(event) => {
            if (handingOff.current) event.preventDefault()
          }}
          className="z-[60] w-80 max-w-[calc(100vw-24px)] border border-border bg-popover p-2 text-foreground shadow-panel"
        >
          <h2 className="border-b border-line px-3 py-3 text-sm font-medium">切换账号</h2>
          <div
            ref={list}
            role="listbox"
            tabIndex={-1}
            aria-label="资源空间"
            onKeyDown={onKeyDown}
            className="max-h-[min(360px,45dvh)] overflow-y-auto py-2"
          >
            {(['personal', 'team'] as const).map((kind) => {
              const items = scopes.data?.scopes.filter((scope) => scope.kind === kind) ?? []
              if (!items.length) return null
              return (
                <div key={kind} role="group" aria-label={kind === 'personal' ? '个人' : '团队'}>
                  <p className="px-3 py-2 text-sm text-muted-foreground">
                    {kind === 'personal' ? '个人' : '团队'}
                  </p>
                  <MenuList>
                    {items.map((scope) => {
                      const Icon = scope.kind === 'team' ? Users : UserRound
                      return (
                        <Button
                          key={scope.id}
                          variant="ghost"
                          role="option"
                          aria-selected={scope.id === scopeId}
                          data-listbox-id={scope.id}
                          tabIndex={activeId === scope.id ? 0 : -1}
                          className={cn(
                            'min-h-12 w-full justify-start gap-3 px-3',
                            scope.id === scopeId && 'bg-accent',
                          )}
                          onClick={() => {
                            handingOff.current = true
                            setOpen(false)
                            onSelect?.()
                            void navigate({
                              to: toolPath,
                              search: {
                                ...(toolPath === '/ai-tools' || toolPath.startsWith('/tools/')
                                  ? { category }
                                  : {}),
                                ...(toolPath === '/tools/image-generator' && imageEntry
                                  ? { entry: imageEntry }
                                  : {}),
                                scopeId: scope.id === `personal:${userId}` ? undefined : scope.id,
                              },
                            })
                          }}
                        >
                          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-contrast/5">
                            <Icon className="size-3.5" aria-hidden />
                          </span>
                          <span className="min-w-0 flex-1 text-left">
                            <span className="block truncate">
                              {scope.name}
                              {scope.archived ? '（已归档）' : ''}
                            </span>
                            {scope.kind === 'team' && (
                              <span className="block text-muted-foreground">
                                {roleLabels[scope.role]}
                              </span>
                            )}
                          </span>
                          {scope.id === scopeId && (
                            <Check className="size-3.5 shrink-0" aria-hidden />
                          )}
                        </Button>
                      )
                    })}
                  </MenuList>
                </div>
              )
            })}
          </div>
          <div className="border-t border-line pt-2">
            <Button
              variant="ghost"
              disabled={blocked}
              className="min-h-11 w-full justify-start gap-3 px-3"
              onClick={() => {
                handingOff.current = true
                setOpen(false)
                onCreateTeam(trigger.current)
              }}
            >
              <Plus className="size-3.5" />
              创建团队
            </Button>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
