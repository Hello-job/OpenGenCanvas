// Adapted from shadcn-admin's NavGroup and sidebar menu (MIT).
import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  Bot,
  ListChecks,
  HardDrive,
  Images,
  Megaphone,
  Plug,
  Network,
  Coins,
  Settings,
  SlidersHorizontal,
  Sparkles,
  ImagePlay,
  Users,
  Wallet,
} from 'lucide-react'
import { webHref } from '@openmera/client/lib/auth/login-redirect'
import { BrandLogo } from '@openmera/ui/components/brand-logo'
import { ButtonLink } from '@openmera/ui/components/ui/beui/button/base'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { cn } from '@openmera/ui/lib/utils'

const navigation = [
  {
    title: messages.gateway,
    items: [
      { label: messages.channelsAndModels, icon: Plug, to: '/providers' },
      { label: messages.callLogs, icon: ListChecks, to: '/call-logs' },
    ],
  },
  {
    title: messages.retail,
    items: [
      { label: messages.publishedModels, icon: Network, to: '/logical-models' },
      { label: messages.modelPrices, icon: Coins, to: '/credit-prices' },
      { label: messages.credits, icon: Wallet, to: '/credits' },
    ],
  },
  {
    title: messages.creationSettings,
    items: [
      { label: messages.agentMemory, icon: Bot, to: '/agent' },
      { label: messages.ecommerce, icon: SlidersHorizontal, to: '/ecommerce' },
      { label: messages.toolMedia, icon: ImagePlay, to: '/tool-media' },
      { label: messages.imageTemplates, icon: Images, to: '/image-templates' },
      { label: messages.creativeSkills, icon: Sparkles, to: '/skills' },
    ],
  },
  {
    title: messages.platformManagement,
    items: [
      { label: messages.users, icon: Users, to: '/users' },
      { label: messages.announcement, icon: Megaphone, to: '/settings/announcement' },
      { label: messages.runtimePolicy, icon: Settings, to: '/settings/runtime-policy' },
      { label: messages.storage, icon: HardDrive, to: '/settings/storage' },
    ],
  },
] as const

export function AdminSidebarBrand({ collapsed }: { collapsed: boolean }) {
  return (
    <Link
      to="/providers"
      search={{}}
      aria-label={messages.brand}
      className={cn('flex h-14 shrink-0 items-center px-4', collapsed && 'justify-center px-0')}
    >
      <BrandLogo compact={collapsed} />
    </Link>
  )
}

export function AdminNavigation({
  collapsed = false,
  close,
}: {
  collapsed?: boolean
  close?: () => void
}) {
  return (
    <nav
      aria-label={messages.navigation}
      className="min-h-0 flex-1 space-y-4 overflow-y-auto overscroll-contain px-2 pt-2 pb-3"
    >
      {navigation.map(({ title, items }) => (
        <section key={title}>
          <h2 className={cn('px-2 py-1.5 text-sm text-muted-foreground', collapsed && 'sr-only')}>
            {title}
          </h2>
          <ul className="flex min-w-0 flex-col gap-1">
            {items.map(({ label, icon: Icon, ...route }) => (
              <li key={route.to}>
                <Tooltip content={collapsed ? label : undefined} side="right">
                  <Link
                    {...route}
                    onClick={close}
                    activeOptions={{ exact: true, includeSearch: false }}
                    activeProps={{ 'aria-current': 'page' }}
                    className={cn(
                      'flex min-h-8 items-center gap-2.5 rounded-[var(--radius-control)] px-2 text-soft hover:bg-accent hover:text-foreground focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring aria-[current=page]:bg-nav-active aria-[current=page]:font-medium aria-[current=page]:text-foreground',
                      collapsed && 'justify-center px-0',
                    )}
                  >
                    <Icon className="size-3.5 shrink-0" aria-hidden />
                    <span className={cn('truncate', collapsed && 'sr-only')}>{label}</span>
                  </Link>
                </Tooltip>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </nav>
  )
}

export function AdminSidebarFooter({ collapsed = false }: { collapsed?: boolean }) {
  return (
    <footer className="shrink-0 border-t border-admin-line p-2">
      <Tooltip content={collapsed ? messages.backToWorkbench : undefined} side="right">
        <ButtonLink
          href={webHref('/workbench')}
          variant="ghost"
          size="sm"
          className={cn(
            'h-9 w-full justify-start gap-2.5 px-2 text-soft',
            collapsed && 'justify-center px-0',
          )}
        >
          <ArrowLeft className="size-3.5 shrink-0" aria-hidden />
          <span className={collapsed ? 'sr-only' : undefined}>{messages.backToWorkbench}</span>
        </ButtonLink>
      </Tooltip>
    </footer>
  )
}
