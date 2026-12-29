import { adminHref } from '@opengencanvas/client/lib/auth/login-redirect'
import type { AccountSettingsSection } from '@/pages/auth/components/account-settings'
import { useRef, useState } from 'react'
import { ChevronRight, ChevronUp, Settings2, ShieldCheck, Users } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import type { User } from '@/lib/auth'
import { UserAvatar } from '@opengencanvas/ui/components/auth/user-avatar'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ThemeSetting } from '@opengencanvas/ui/components/theme-switcher'
import { AccountCreditLink } from '@/components/auth/account-credit-link'
import { PlatformScopePicker } from '@/components/platform/platform-scope-picker'

export function UserMenu({
  user,
  compact = false,
  scopeId,
  scopeDisabled,
  onScopeSelect,
  onManageTeams,
  onOpenSettings,
  onCreateTeam,
}: {
  user: User
  compact?: boolean
  scopeId: string
  scopeDisabled: boolean
  onScopeSelect: () => void
  onManageTeams: (trigger: HTMLButtonElement | null) => void
  onOpenSettings: (section: AccountSettingsSection, trigger: HTMLButtonElement | null) => void
  onCreateTeam: (trigger: HTMLButtonElement | null) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const managing = useRef(false)
  const [open, setOpen] = useState(false)
  const linkClassName =
    'flex min-h-11 items-center gap-2.5 rounded-lg px-3 text-sm text-soft outline-none hover:text-foreground focus-visible:ring-1 focus-visible:ring-ring'

  return (
    <Popover.Root
      open={open}
      onOpenChange={(next) => {
        managing.current = false
        setOpen(next)
      }}
    >
      <Popover.Trigger asChild>
        <Button
          ref={trigger}
          variant="ghost"
          aria-label="个人菜单"
          className={cn(
            'max-w-full justify-start gap-2.5 px-2.5 text-soft focus-visible:ring-2 focus-visible:ring-foreground/15',
            compact ? 'size-8 justify-center p-0' : 'w-full px-0',
          )}
        >
          <UserAvatar userId={user.id} name={user.email} className="size-7" aria-hidden="true" />
          {!compact && (
            <>
              <span className="min-w-0 flex-1 truncate text-left">{user.email}</span>
              <ChevronUp size={14} className="shrink-0" aria-hidden="true" />
            </>
          )}
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          cornerRadius="menu"
          onCloseAutoFocus={(event) => {
            if (managing.current) event.preventDefault()
          }}
          side={compact ? 'right' : 'top'}
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="个人菜单"
          className="z-50 w-76 max-w-[calc(100vw-24px)] border border-border bg-popover p-3 text-foreground shadow-panel"
        >
          <div className="flex min-h-16 items-center gap-3 px-2 pb-3">
            <UserAvatar
              userId={user.id}
              name={user.email}
              className="size-10 shrink-0"
              aria-hidden
            />
            <span className="min-w-0 truncate text-sm font-medium" title={user.email}>
              {user.email}
            </span>
          </div>
          <div className="mb-2 rounded-xl bg-field p-1">
            <PlatformScopePicker
              userId={user.id}
              scopeId={scopeId}
              disabled={scopeDisabled}
              className="bg-transparent text-foreground hover:bg-accent"
              onCreateTeam={() => {
                managing.current = true
                setOpen(false)
                onCreateTeam(trigger.current)
              }}
              onSelect={() => {
                setOpen(false)
                onScopeSelect()
              }}
            />
            <AccountCreditLink
              userId={user.id}
              scopeId={scopeId}
              active={open}
              onSelect={() => {
                managing.current = true
                setOpen(false)
                onOpenSettings('credits', trigger.current)
              }}
            />
            <Button
              variant="ghost"
              disabled={scopeDisabled}
              className={cn(linkClassName, 'w-full justify-start')}
              onClick={() => {
                managing.current = true
                setOpen(false)
                onManageTeams(trigger.current)
              }}
            >
              <Users className="size-3.5" aria-hidden />
              <span className="flex-1 text-left">团队管理</span>
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
            </Button>
          </div>
          <MenuList>
            <Button
              variant="ghost"
              className={cn(linkClassName, 'w-full justify-start')}
              onClick={() => {
                managing.current = true
                setOpen(false)
                onOpenSettings('general', trigger.current)
              }}
            >
              <Settings2 size={14} aria-hidden="true" />
              <span className="flex-1 text-left">账户设置</span>
              <ChevronRight className="size-3.5 text-muted-foreground" aria-hidden />
            </Button>
            {user.role === 'admin' && (
              <a
                href={adminHref()}
                className={linkClassName}
                onClick={() => {
                  setOpen(false)
                  onScopeSelect()
                }}
              >
                <ShieldCheck size={14} aria-hidden="true" />
                管理后台
              </a>
            )}
          </MenuList>
          <div className="mt-2 border-t border-line pt-2">
            <ThemeSetting />
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
