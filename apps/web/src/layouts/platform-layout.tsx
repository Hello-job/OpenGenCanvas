import type { AccountSettingsSection } from '@/pages/auth/components/account-settings'
import { lazy, Suspense, useEffect, useRef, useState, type ReactNode } from 'react'
import { PanelLeftOpen } from 'lucide-react'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { User } from '@/lib/auth'
import { PlatformSidebar } from '@/components/platform/platform-sidebar'
import {
  AnimatedSidebarProvider,
  AnimatedSidebarTrigger,
} from '@/components/ui/beui/animated-sidebar'
import {
  syncPlatformSidebarPreference,
  usePlatformSidebarStore,
} from '@/stores/platform-sidebar-store'

const TeamManagement = lazy(() =>
  import('@/pages/teams/components/members/team-management').then((module) => ({
    default: module.TeamManagement,
  })),
)

const AccountSettings = lazy(() =>
  import('@/pages/auth/components/account-settings').then((module) => ({
    default: module.AccountSettings,
  })),
)
const CreateTeamDialog = lazy(() =>
  import('@/pages/teams/components/overview/create-team-dialog').then((module) => ({
    default: module.CreateTeamDialog,
  })),
)

export function PlatformLayout({
  user,
  children,
  contained = false,
  scopeId = `personal:${user.id}`,
  scopeDisabled = false,
  workspace = false,
}: {
  user: User
  children: ReactNode
  contained?: boolean
  scopeId?: string
  scopeDisabled?: boolean
  workspace?: boolean
}) {
  const [management, setManagement] = useState<{ teamId?: string } | null>(null)
  const [settings, setSettings] = useState<{
    section: AccountSettingsSection
    scopeId: string
  } | null>(null)
  const [creating, setCreating] = useState(false)
  const returnFocus = useRef<HTMLButtonElement | null>(null)
  const mobileTrigger = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    setManagement(null)
    setSettings(null)
    setCreating(false)
  }, [scopeId])
  function restoreMenuFocus() {
    const trigger = returnFocus.current
    if (trigger?.isConnected && trigger.getClientRects().length) trigger.focus()
    else mobileTrigger.current?.focus()
  }
  useEffect(syncPlatformSidebarPreference, [])
  const open = usePlatformSidebarStore((state) => state.open)
  const setOpen = usePlatformSidebarStore((state) => state.setOpen)
  return (
    <AnimatedSidebarProvider
      open={open}
      onOpenChange={setOpen}
      className="flex h-dvh min-h-0 overflow-hidden bg-shell text-sm"
    >
      <PlatformSidebar
        user={user}
        scopeId={scopeId}
        scopeDisabled={scopeDisabled}
        onOpenSettings={(section, trigger) => {
          returnFocus.current = trigger
          setSettings({ section, scopeId })
        }}
        onCreateTeam={(trigger) => {
          returnFocus.current = trigger
          setCreating(true)
        }}
        onManageTeams={(trigger) => {
          returnFocus.current = trigger
          setManagement({ teamId: scopeId.startsWith('team:') ? scopeId.slice(5) : undefined })
        }}
      />
      <div
        className={cn(
          'flex min-h-0 min-w-0 flex-1 flex-col overflow-x-hidden overflow-y-auto bg-workspace',
          contained && 'overflow-hidden',
          workspace && 'isolate',
        )}
      >
        <div className="flex h-12 shrink-0 items-center px-3 md:hidden">
          <AnimatedSidebarTrigger ref={mobileTrigger} className="sidebar-icon-trigger">
            <PanelLeftOpen data-sidebar-icon="panel-open" aria-hidden />
          </AnimatedSidebarTrigger>
        </div>
        {children}
      </div>
      {management && (
        <Suspense fallback={null}>
          <TeamManagement
            user={user}
            initialTeamId={management.teamId}
            onClose={() => setManagement(null)}
            restoreFocus={restoreMenuFocus}
          />
        </Suspense>
      )}
      {settings && (
        <Suspense fallback={null}>
          <AccountSettings
            user={user}
            scopeId={settings.scopeId}
            initialSection={settings.section}
            onClose={() => setSettings(null)}
            restoreFocus={restoreMenuFocus}
          />
        </Suspense>
      )}
      {creating && (
        <Suspense fallback={null}>
          <CreateTeamDialog
            user={user}
            onClose={() => setCreating(false)}
            onCreated={(teamId) => {
              setCreating(false)
              setManagement({ teamId })
            }}
            restoreFocus={restoreMenuFocus}
          />
        </Suspense>
      )}
    </AnimatedSidebarProvider>
  )
}
