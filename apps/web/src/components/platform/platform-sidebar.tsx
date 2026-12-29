import { Link, useRouterState } from '@tanstack/react-router'
import {
  Clapperboard,
  FolderOpen,
  MessageSquare,
  PanelLeftClose,
  PanelLeftOpen,
  ShoppingBag,
} from 'lucide-react'
import {
  AssetsIcon,
  CreateIcon,
  SkillIcon,
  ToolsIcon,
  StageIcon,
} from '@opengencanvas/ui/components/icons/product-icons'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { SharedLayoutBg } from '@opengencanvas/ui/components/ui/beui/shared-layout-bg'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import { UserMenu } from '@/components/auth/user-menu'
import { PlatformScopePicker } from '@/components/platform/platform-scope-picker'
import { SidebarRecent } from '@/components/platform/sidebar-recent'
import { SidebarNewCanvas } from '@/components/platform/sidebar-new-canvas'
import { projectMessages } from '@/i18n/messages/projects'
import {
  AnimatedSidebar,
  AnimatedSidebarTrigger,
  useAnimatedSidebar,
} from '@/components/ui/beui/animated-sidebar'
import type { AccountSettingsSection } from '@/pages/auth/components/account-settings'
import type { User } from '@/lib/auth'
import './sidebar-icon-motion.css'

const mainLinks = [
  { to: '/workbench', label: projectMessages.newCreation, icon: CreateIcon, motion: 'compose' },
  { to: '/canvas', label: projectMessages.projects, icon: FolderOpen, motion: 'folder' },
  { to: '/explore', label: projectMessages.skills, icon: SkillIcon, motion: 'skill' },
  { to: '/ai-tools', label: 'AI 工具', icon: ToolsIcon, motion: 'tools' },
  { to: '/assets', label: '资产库', icon: AssetsIcon, motion: 'assets' },
] as const
const quickConversation = {
  to: '/agent',
  label: projectMessages.quickConversation,
  icon: MessageSquare,
  motion: 'message',
} as const
const studioLinks = [
  { to: '/drama-studio', label: '短剧工作室', icon: Clapperboard, motion: 'clapperboard' },
  { to: '/marketing-studio', label: '营销工作室', icon: ShoppingBag, motion: 'shopping-bag' },
  { to: '/studio', label: '3D-BOX', icon: StageIcon, motion: 'stage' },
] as const
const navigationLinks = [...mainLinks, ...studioLinks]
const sidebarHighlight = {
  inset: 0,
  positionOnly: true,
  clearOnMouseLeave: true,
  pillClassName: 'rounded-[var(--radius-control)] bg-nav-active',
}

export function PlatformSidebar({
  user,
  scopeId,
  scopeDisabled,
  onManageTeams,
  onOpenSettings,
  onCreateTeam,
}: {
  user: User
  scopeId: string
  scopeDisabled: boolean
  onManageTeams: (trigger: HTMLButtonElement | null) => void
  onOpenSettings: (section: AccountSettingsSection, trigger: HTMLButtonElement | null) => void
  onCreateTeam: (trigger: HTMLButtonElement | null) => void
}) {
  const { open, isMobile, setOpenMobile } = useAnimatedSidebar()
  const collapsed = !isMobile && !open
  const pathname = useRouterState({ select: (s) => s.location.pathname.replace(/\/$/, '') })
  const ownSpace = scopeId === 'personal:' + user.id
  const homeSearch = { scopeId: ownSpace ? undefined : scopeId }
  const afterNav = () => setOpenMobile(false)
  const row = cn(
    'sidebar-icon-trigger relative flex h-8 w-full min-w-0 items-center gap-1 rounded-lg px-2 text-foreground',
    collapsed && 'justify-center px-0',
  )
  function renderLink({
    to,
    label,
    icon: Icon,
    motion,
  }: (typeof navigationLinks)[number] | typeof quickConversation) {
    const active = pathname === to || (to === '/ai-tools' && pathname.startsWith('/tools/'))
    const currentView = active && (to === '/workbench' || to === '/canvas')
    return (
      <div
        key={to}
        className={cn(
          'min-w-0 rounded-lg',
          collapsed && 'mx-auto w-8',
          active && (currentView ? 'bg-workspace' : 'bg-nav-active'),
          to === studioLinks[0].to && [
            'mt-3 before:absolute before:-top-2 before:border-t before:border-line',
            collapsed ? 'before:inset-x-1' : 'before:inset-x-2',
          ],
        )}
      >
        <Tooltip content={collapsed ? label : null} side="right">
          <Link
            to={to}
            search={to === '/agent' ? {} : to === '/studio' ? undefined : homeSearch}
            aria-label={label}
            aria-current={active ? 'page' : undefined}
            activeOptions={{ includeSearch: false }}
            activeProps={{ 'aria-current': 'page' }}
            onClick={afterNav}
            className={cn(row, active && 'font-medium')}
          >
            {currentView && (
              <span
                aria-hidden
                className={cn(
                  'absolute h-5 w-0.5 rounded-full bg-foreground shadow-[0_0_12px_3px_var(--color-border-strong)]',
                  collapsed ? '-left-4' : '-left-3',
                )}
              />
            )}
            <span className="grid size-6 shrink-0 place-items-center">
              <Icon className="size-3.5" data-sidebar-icon={motion} aria-hidden />
            </span>
            {!collapsed && <span className="truncate">{label}</span>}
          </Link>
        </Tooltip>
      </div>
    )
  }
  return (
    <AnimatedSidebar>
      <div className="flex h-full min-h-0 flex-col px-3 py-3">
        <div
          className={cn(
            'mb-4 flex h-12 shrink-0 items-center gap-2 px-2',
            collapsed && 'justify-center px-0',
          )}
        >
          {!collapsed && (
            <Link
              to="/workbench"
              search={homeSearch}
              aria-label="OpenGenCanvas"
              onClick={afterNav}
              className="flex min-h-8 items-center"
            >
              <BrandLogo />
            </Link>
          )}
          <AnimatedSidebarTrigger
            restoreFocus={!isMobile}
            className={cn('sidebar-icon-trigger', collapsed ? 'group relative size-10' : 'ml-auto')}
          >
            {collapsed ? (
              <>
                <span className="grid place-items-center group-hover:opacity-0 group-focus-visible:opacity-0">
                  <BrandLogo compact />
                </span>
                <PanelLeftOpen
                  className="absolute opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100"
                  data-sidebar-icon="panel-open"
                  aria-hidden
                />
              </>
            ) : (
              <PanelLeftClose data-sidebar-icon="panel-close" aria-hidden />
            )}
          </AnimatedSidebarTrigger>
        </div>
        {!collapsed && (
          <PlatformScopePicker
            navigation
            userId={user.id}
            scopeId={scopeId}
            disabled={scopeDisabled}
            onSelect={afterNav}
            className="mb-1 shrink-0"
            onCreateTeam={onCreateTeam}
          />
        )}
        <div className="-mx-3 min-h-0 flex-1 [scrollbar-width:none] overflow-y-auto px-3">
          <nav aria-label="平台导航">
            <SharedLayoutBg {...sidebarHighlight} className="gap-1">
              {navigationLinks.map(renderLink)}
            </SharedLayoutBg>
          </nav>
          {collapsed ? (
            <div className="mt-3 grid justify-items-center gap-2 border-t border-line pt-2">
              <SidebarNewCanvas
                key={scopeId}
                userId={user.id}
                scopeId={scopeId}
                disabled={scopeDisabled}
              />
            </div>
          ) : (
            <div className="mt-4 space-y-4">
              <SidebarRecent userId={user.id} scopeId={scopeId} onNavigate={afterNav} />
            </div>
          )}
          {ownSpace && (
            <nav aria-label={projectMessages.quickConversation} className="mt-2">
              <SharedLayoutBg {...sidebarHighlight}>{renderLink(quickConversation)}</SharedLayoutBg>
            </nav>
          )}
        </div>
        <div className="flex min-h-10 shrink-0 items-center pt-3">
          <UserMenu
            user={user}
            compact={collapsed}
            scopeId={scopeId}
            scopeDisabled={scopeDisabled}
            onScopeSelect={afterNav}
            onOpenSettings={(section, trigger) => {
              afterNav()
              onOpenSettings(section, trigger)
            }}
            onCreateTeam={(trigger) => {
              afterNav()
              onCreateTeam(trigger)
            }}
            onManageTeams={(trigger) => {
              afterNav()
              onManageTeams(trigger)
            }}
          />
        </div>
      </div>
    </AnimatedSidebar>
  )
}
