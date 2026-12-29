import { useEffect, useRef, useState } from 'react'
import { Link, useRouterState } from '@tanstack/react-router'
import { Check, ChevronRight, CircleUserRound, PanelLeft, X } from 'lucide-react'
import { webHref } from '@opengencanvas/client/lib/auth/login-redirect'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { cn } from '@opengencanvas/ui/lib/utils'
import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { navigation } from './navigation'
import { NavigationIcon } from './navigation-icons'

type Group = (typeof navigation)[number]

export function AdminSidebarBrand({
  collapsed = false,
  close,
}: {
  collapsed?: boolean
  close?: () => void
}) {
  return (
    <Link
      to="/providers"
      search={{}}
      onClick={close}
      aria-label={messages.brand}
      className={cn(
        'flex h-(--admin-header) shrink-0 items-center gap-1.5 text-white',
        collapsed ? 'justify-center' : 'px-4',
      )}
    >
      <span
        className="admin-brand-mark"
        style={{ maskImage: `url(${import.meta.env.BASE_URL}brand/opengencanvas-mark.svg)` }}
        aria-hidden
      />
      {!collapsed && (
        <span className="text-[clamp(15px,1.23vw,19px)] tracking-tight">OpenGenCanvas</span>
      )}
    </Link>
  )
}

function GroupLinks({ group, close }: { group: Group; close: () => void }) {
  return (
    <>
      {group.items.map(({ label, icon, to }) => (
        <Link
          key={to}
          to={to}
          onClick={close}
          activeOptions={{ exact: true, includeSearch: false }}
          activeProps={{ 'aria-current': 'page' }}
          className="admin-nav-link group"
        >
          <NavigationIcon name={icon} />
          {label}
          <Check className="ms-auto hidden size-4 group-aria-[current=page]:block" aria-hidden />
        </Link>
      ))}
      {group.title === messages.platformManagement && (
        <a className="admin-nav-link" href={webHref('/account')}>
          <CircleUserRound className="admin-navigation-icon" aria-hidden />
          {messages.account}
        </a>
      )}
    </>
  )
}

function Flyout({
  group,
  active,
  collapsed,
  open,
  setOpen,
}: {
  group: Group
  active: boolean
  collapsed: boolean
  open: boolean
  setOpen: (value: boolean) => void
}) {
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  const hovering = useRef(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const content = useRef<HTMLDivElement>(null)
  const Icon = group.icon
  function toggle(value: boolean) {
    clearTimeout(timer.current)
    hovering.current = false
    setOpen(value)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  return (
    <Popover.Root open={open} onOpenChange={toggle}>
      <Popover.Trigger asChild>
        <button
          ref={trigger}
          type="button"
          className={cn('admin-nav-link', collapsed && 'is-collapsed')}
          data-active={active}
          aria-label={group.title}
          onPointerEnter={(event) => {
            if (event.pointerType !== 'mouse') return
            clearTimeout(timer.current)
            if (!open)
              timer.current = setTimeout(() => {
                hovering.current = true
                setOpen(true)
              }, 100)
          }}
          onPointerLeave={() => {
            clearTimeout(timer.current)
            if (hovering.current) timer.current = setTimeout(() => toggle(false), 180)
          }}
          onClick={(event) => {
            // A click after hover keeps the flyout open for keyboard navigation.
            if (open && hovering.current) {
              event.preventDefault()
              toggle(true)
              content.current?.querySelector('a')?.focus()
            }
          }}
        >
          <Icon className="admin-navigation-icon" aria-hidden />
          {!collapsed && (
            <>
              {group.title}
              <ChevronRight className="ms-auto size-4" aria-hidden />
            </>
          )}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={content}
          side="right"
          align="start"
          sideOffset={12}
          collisionPadding={8}
          cornerRadius="menu"
          aria-label={group.title}
          className="z-50 max-h-(--radix-popover-content-available-height) w-52 overflow-auto border border-border bg-popover p-2 text-foreground shadow-dropdown"
          onPointerEnter={() => clearTimeout(timer.current)}
          onPointerLeave={() => {
            if (hovering.current) timer.current = setTimeout(() => toggle(false), 160)
          }}
          onOpenAutoFocus={(e) => {
            if (hovering.current) e.preventDefault()
          }}
          onCloseAutoFocus={(e) => e.preventDefault()}
          onEscapeKeyDown={() => {
            if (!hovering.current) trigger.current?.focus()
          }}
        >
          {collapsed && (
            <div className="px-3 py-1.5 text-xs text-muted-foreground">{group.title}</div>
          )}
          <GroupLinks group={group} close={() => toggle(false)} />
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

export function AdminNavigation({
  collapsed = false,
  close,
}: {
  collapsed?: boolean
  close?: () => void
}) {
  const path = useRouterState({ select: (state) => state.location.pathname.replace(/\/$/, '') })
  const [expanded, setExpanded] = useState<Group['title']>()
  return (
    <nav
      aria-label={messages.navigation}
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto overscroll-contain py-2',
        collapsed ? 'px-2' : 'px-3',
      )}
    >
      {navigation.map((group) => {
        const { title, items, icon: Icon } = group
        const active = items.some((item) => path.endsWith(item.to))
        const open = expanded === title
        if (items.length === 1)
          return (
            <Tooltip key={title} content={collapsed ? title : undefined} side="right">
              <Link
                to={items[0].to}
                onClick={close}
                activeProps={{ 'aria-current': 'page' }}
                className={cn('admin-nav-link', collapsed && 'is-collapsed')}
                aria-label={title}
              >
                <Icon className="admin-navigation-icon" aria-hidden />
                {!collapsed && title}
              </Link>
            </Tooltip>
          )
        if (close)
          return (
            <div key={title}>
              <button
                type="button"
                className="admin-nav-link"
                aria-expanded={open}
                data-active={active && !open}
                onClick={() => setExpanded(open ? undefined : title)}
              >
                <Icon className="admin-navigation-icon" aria-hidden />
                {title}
                <ChevronRight className={cn('ms-auto size-4', open && 'rotate-90')} aria-hidden />
              </button>
              {open && (
                <div className="ms-4 mt-1">
                  <GroupLinks group={group} close={close} />
                </div>
              )}
            </div>
          )
        return (
          <Flyout
            key={title}
            group={group}
            active={active}
            collapsed={collapsed}
            open={open}
            setOpen={(value) =>
              setExpanded((current) => (value ? title : current === title ? undefined : current))
            }
          />
        )
      })}
    </nav>
  )
}

export function MobileNavigation() {
  const [open, setOpen] = useState(false)
  const close = () => setOpen(false)
  useEffect(() => {
    const desktop = window.matchMedia('(min-width: 695px)')
    desktop.addEventListener('change', close)
    return () => desktop.removeEventListener('change', close)
  }, [])
  return (
    <Dialog.Root open={open} onOpenChange={setOpen}>
      <Dialog.Trigger asChild>
        <Button
          variant="ghost"
          size="icon"
          aria-label={messages.open}
          className="shrink-0 min-[695px]:hidden"
        >
          <PanelLeft className="size-4" aria-hidden />
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-admin-shade fixed inset-0 z-[100]" />
        <Dialog.Content
          className="admin-navigation-surface fixed inset-y-0 start-0 z-[101] flex w-[min(17rem,85vw)] flex-col rounded-e-content text-foreground shadow-panel"
          aria-describedby={undefined}
        >
          <div className="flex shrink-0 items-center justify-between pe-3">
            <Dialog.Title className="sr-only">{messages.navigation}</Dialog.Title>
            <AdminSidebarBrand close={close} />
            <Dialog.Close asChild>
              <Button variant="ghost" size="icon" aria-label={messages.close}>
                <X className="size-4" aria-hidden />
              </Button>
            </Dialog.Close>
          </div>
          <AdminNavigation close={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
