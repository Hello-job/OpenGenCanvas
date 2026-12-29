import { useEffect, useRef, useState } from 'react'
import { Search, Menu, X, Image, Video, Box, Workflow } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { BrandLogo } from '@opengencanvas/ui/components/brand-logo'
import { footerGroups, publicNavigation, quickActions, tools } from '@/i18n/messages/marketing'
import { cn } from '@opengencanvas/ui/lib/utils'

const actionIcons = { Image, Video, Box, Workflow }
export function MarketingHeader({ signedIn }: { signedIn: boolean }) {
  const [menu, setMenu] = useState<string | null>(null)
  const [mobile, setMobile] = useState(false)
  const [search, setSearch] = useState(false)
  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault()
        setSearch((value) => !value)
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  return (
    <>
      <header className="absolute inset-x-0 top-0 z-40 flex h-16 items-center gap-3 px-4 text-sm text-white md:px-6">
        <Button
          variant="ghost"
          size="icon"
          aria-label="更多导航"
          onClick={() => setMobile(true)}
          className="-ml-2 text-white hover:bg-white/10"
        >
          <Menu className="size-3.5" />
        </Button>
        <a href="/" aria-label="OpenGenCanvas" className="flex min-h-11 items-center">
          <BrandLogo className="hidden w-40 md:block light:brightness-100" />
          <BrandLogo compact className="w-8 md:hidden light:brightness-100" />
        </a>
        <nav
          aria-label="创作导航"
          className="absolute left-1/2 hidden -translate-x-1/2 items-center gap-6 lg:flex"
        >
          {publicNavigation.map(([label, href]) => (
            <a
              key={href}
              href={href}
              className="flex h-9 items-center text-sm text-white/90 hover:text-white"
            >
              {label}
            </a>
          ))}
        </nav>

        <div className="ml-auto flex items-center gap-3 lg:gap-8">
          <Button
            variant="outline"
            onClick={() => setSearch(true)}
            aria-label="Search or create"
            className="gap-2 border-white/20 bg-transparent px-4 text-white/70 hover:bg-white/10 hover:text-white"
          >
            <Search className="size-3.5" aria-hidden />
            <span className="hidden min-[1220px]:inline">Search or create</span>
          </Button>
          {!signedIn && (
            <a
              href="/login"
              className="flex h-10 items-center rounded-lg bg-white px-4 text-sm text-black sm:bg-transparent sm:px-0 sm:text-white"
            >
              登录
            </a>
          )}
          <a
            href={signedIn ? '/workbench' : '/login'}
            className={cn(
              'h-10 items-center rounded-lg bg-white px-4 text-sm text-black',
              signedIn ? 'flex' : 'hidden sm:flex',
            )}
          >
            {signedIn ? '进入工作台' : '开始创作'}
          </a>
        </div>
      </header>
      <Dialog.Root
        open={mobile}
        onOpenChange={(open) => {
          setMobile(open)
          if (!open) setMenu(null)
        }}
      >
        <Dialog.Portal>
          <Dialog.Overlay className="fixed inset-0 z-50 bg-[#191919]" />
          <Dialog.Content
            aria-describedby={undefined}
            className="fixed inset-0 z-50 overflow-auto bg-[#191919] p-4 [font-family:system-ui,sans-serif] text-white"
          >
            <Dialog.Title className="sr-only">更多导航</Dialog.Title>
            <div className="mb-4 flex items-center justify-between">
              <BrandLogo compact className="w-8 light:brightness-100" />
              <Dialog.Close asChild>
                <Button variant="ghost" size="icon" aria-label="关闭导航" className="text-white">
                  <X className="size-3.5" />
                </Button>
              </Dialog.Close>
            </div>
            <nav aria-label="创作入口" className="grid gap-1">
              {publicNavigation.map(([label, href]) => (
                <a
                  key={href}
                  href={href}
                  onClick={() => setMobile(false)}
                  className="flex min-h-10 items-center rounded-lg px-3 hover:bg-white/10"
                >
                  {label}
                </a>
              ))}
            </nav>
            <nav
              aria-label="更多资源"
              className="mt-6 flex flex-wrap gap-3 border-t border-white/10 pt-4"
            >
              {footerGroups.map(([name, items]) => (
                <Popover.Root
                  key={name}
                  open={menu === name}
                  onOpenChange={(open) => setMenu(open ? name : null)}
                >
                  <Popover.Trigger asChild>
                    <Button
                      variant="ghost"
                      className={cn(
                        'h-11 rounded-none px-0 text-base text-white hover:bg-transparent hover:text-white',
                        menu === name && 'text-neutral-300',
                      )}
                    >
                      {name}
                    </Button>
                  </Popover.Trigger>
                  <Popover.Portal>
                    <Popover.Content
                      align="start"
                      sideOffset={7}
                      collisionPadding={20}
                      className="z-[65] w-64 max-w-[calc(100vw-40px)] overflow-auto rounded-[10px] border-white/10 bg-[#191919] p-4 [font-family:system-ui,sans-serif] text-white"
                    >
                      {items.map(([label, href]) => (
                        <a
                          key={label}
                          href={href}
                          onClick={() => {
                            setMenu(null)
                            setMobile(false)
                          }}
                          className="flex min-h-10 items-center rounded-lg px-3 text-sm hover:bg-white/10"
                        >
                          {label}
                        </a>
                      ))}
                    </Popover.Content>
                  </Popover.Portal>
                </Popover.Root>
              ))}
            </nav>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
      <SearchDialog open={search} onOpenChange={setSearch} />
    </>
  )
}
function SearchDialog({
  open,
  onOpenChange,
}: {
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  const [query, setQuery] = useState('')
  const listRef = useRef<HTMLDivElement>(null)
  const keyword = query.trim().toLowerCase()
  const results = keyword
    ? [
        ...quickActions.filter(({ name }) => name.toLowerCase().includes(keyword)),
        ...tools
          .filter(
            ({ name }) =>
              name.toLowerCase().includes(keyword) &&
              !quickActions.some((action) => action.name === name),
          )
          .map(({ name, href }) => ({ name, href, icon: 'Image' as const })),
      ]
    : quickActions
  return (
    <Dialog.Root
      open={open}
      onOpenChange={(next) => {
        onOpenChange(next)
        if (!next) setQuery('')
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[90] bg-black/75" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-[12vh] left-1/2 z-[91] w-[calc(100%-32px)] max-w-[672px] -translate-x-1/2 overflow-hidden rounded-3xl border border-white/10 bg-[#191919] [font-family:system-ui,sans-serif] text-white"
        >
          <Dialog.Title className="sr-only">Search or create</Dialog.Title>
          <div className="flex h-12 items-center gap-3 border-b border-white/10 px-5">
            <Search className="size-3.5 shrink-0 text-white/50" aria-hidden />
            <input
              aria-label="Type a command or search..."
              placeholder="Type a command or search..."
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'ArrowDown') {
                  event.preventDefault()
                  listRef.current?.querySelector<HTMLAnchorElement>('a')?.focus()
                }
              }}
              className="min-w-0 flex-1 bg-transparent text-sm outline-none placeholder:text-white/50"
            />
            <kbd className="text-xs text-white/40">⌘ K</kbd>
            <Dialog.Close asChild>
              <Button
                variant="ghost"
                size="icon"
                aria-label="Close search"
                className="text-white/70"
              >
                <X className="size-3.5" />
              </Button>
            </Dialog.Close>
          </div>
          <div
            ref={listRef}
            role="menu"
            aria-label="Quick actions"
            tabIndex={-1}
            onKeyDown={(event) => {
              if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return
              const links = Array.from(event.currentTarget.querySelectorAll<HTMLAnchorElement>('a'))
              const current = links.indexOf(document.activeElement as HTMLAnchorElement)
              event.preventDefault()
              links[
                (current + (event.key === 'ArrowDown' ? 1 : -1) + links.length) % links.length
              ]?.focus()
            }}
            className="max-h-[400px] overflow-y-auto p-4"
          >
            <p className="mb-2 px-2 text-xs text-white/60">QUICK ACTIONS</p>
            {results.map(({ name, href, icon }) => {
              const Icon = actionIcons[icon]
              return (
                <a
                  key={name}
                  role="menuitem"
                  href={href}
                  className="flex min-h-10 items-center gap-3 rounded-lg px-2 text-sm hover:bg-white/10 focus:bg-white/10 focus:outline-none"
                >
                  <span className="flex size-8 items-center justify-center rounded-lg bg-white/5 text-white/80">
                    <Icon aria-hidden className="size-3.5" />
                  </span>
                  {name}
                </a>
              )
            })}
          </div>
          <div className="flex min-h-10 items-center gap-3 bg-white/5 px-6 text-xs text-white/60">
            <span>↑ ↓ Navigate</span>
            <span>↵ Select</span>
            <span>ESC Close</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
