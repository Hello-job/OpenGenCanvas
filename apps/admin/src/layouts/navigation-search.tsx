import { useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Input } from '@/components/ui/beui/input'
import { ProviderIcon } from '@/components/icons/provider-icon'
import { adminNavigationMessages as messages } from '@/i18n/messages/navigation'
import { getModelAdminData } from '@/pages/admin/model-management/services/model-admin'
import { destinations } from './navigation'
import { NavigationIcon } from './navigation-icons'

export function NavigationSearch() {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const word = text.trim().toLowerCase()
  const matches = (value: string) => value.toLowerCase().includes(word)
  const pages = destinations.filter((item) => matches(item.label + ' ' + item.group))
  const catalog = useQuery({
    queryKey: ['model-admin'],
    queryFn: getModelAdminData,
    enabled: open && !!word,
    staleTime: 60000,
    retry: false,
  })
  const channels = word
    ? (catalog.data?.connections?.filter((row) => matches(row.name)).slice(0, 8) ?? [])
    : []
  const models = word
    ? (catalog.data?.models
        ?.filter((row) => matches(row.name + ' ' + (row.upstreamModel ?? '')))
        .slice(0, 8) ?? [])
    : []
  function toggle(next: boolean) {
    setOpen(next)
    if (!next) setText('')
  }
  const close = () => toggle(false)
  useEffect(() => {
    const shortcut = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        event.isComposing ||
        !(event.metaKey || event.ctrlKey) ||
        event.key.toLowerCase() !== 'k'
      )
        return
      if (document.querySelector('[aria-modal="true"],[role="dialog"],[role="alertdialog"]')) return
      event.preventDefault()
      setOpen(true)
    }
    window.addEventListener('keydown', shortcut)
    return () => window.removeEventListener('keydown', shortcut)
  }, [])
  return (
    <Dialog.Root open={open} onOpenChange={toggle}>
      <Dialog.Trigger asChild>
        <Button
          size="sm"
          variant="outline"
          className="w-8 bg-popover px-0 text-xs text-muted-foreground shadow-control sm:w-36 sm:justify-start sm:px-2"
          aria-label={messages.searchAdmin}
          aria-keyshortcuts="Meta+k Control+k"
        >
          <Search className="size-3.5" aria-hidden />
          <span className="hidden sm:inline">{messages.search}</span>
          <kbd className="ms-auto hidden rounded bg-shell px-1.5 py-0.5 font-sans text-[11px] sm:inline">
            ⌘ K
          </kbd>
        </Button>
      </Dialog.Trigger>
      <Dialog.Portal>
        <Dialog.Overlay className="bg-admin-shade z-[100]" />
        <Dialog.Content
          className={Dialog.centeredContentClassName + ' max-w-md gap-3 p-4'}
          aria-describedby={undefined}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            const links = Array.from(event.currentTarget.querySelectorAll('a'))
            const current = links.findIndex((item) => item === event.target)
            if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
              event.preventDefault()
              links[0]?.click()
            }
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              const next = event.key === 'ArrowDown' ? current + 1 : current - 1
              if (next < 0 || next >= links.length)
                event.currentTarget.querySelector('input')?.focus()
              else links[next].focus()
            }
          }}
        >
          <div className="flex items-center gap-2">
            <Dialog.Title className="sr-only">{messages.searchAdmin}</Dialog.Title>
            <Input
              type="search"
              aria-label={messages.searchAdmin}
              placeholder={messages.searchHint}
              value={text}
              onChange={(event) => setText(event.target.value)}
              leftIcon={<Search />}
            />
            <Dialog.Close asChild>
              <Button
                size="icon"
                variant="ghost"
                className="shrink-0"
                aria-label={messages.closeSearch}
              >
                <X className="size-4" />
              </Button>
            </Dialog.Close>
          </div>
          <div className="grid max-h-[55dvh] min-h-0 gap-0.5 overflow-auto">
            {pages.map((item) => (
              <Link key={item.to} to={item.to} onClick={close} className="admin-nav-link">
                <NavigationIcon name={item.icon} />
                {item.label}
                <small className="ms-auto text-muted-foreground">{item.group}</small>
              </Link>
            ))}
            {channels.map((row) => (
              <Link
                key={row.id}
                to="/providers"
                search={{ connection: row.id }}
                onClick={close}
                className="admin-nav-link"
              >
                <ProviderIcon provider={row.provider} />
                <span className="truncate">{row.name}</span>
                <small className="ms-auto shrink-0 text-muted-foreground">{messages.channel}</small>
              </Link>
            ))}
            {models.map((row) => (
              <Link
                key={row.id}
                to="/providers"
                search={{ connection: row.connectionId, model: row.id }}
                onClick={close}
                className="admin-nav-link"
              >
                <ModelIcon model={row} />
                <span className="truncate">{row.name}</span>
                <small className="ms-auto max-w-1/3 truncate text-muted-foreground">
                  {catalog.data?.connections?.find((c) => c.id === row.connectionId)?.name ??
                    messages.model}
                </small>
              </Link>
            ))}
            {word && (
              <div role="status" className="text-center text-xs text-muted-foreground empty:hidden">
                {catalog.isFetching
                  ? messages.loading
                  : catalog.isError
                    ? messages.lookupError
                    : !pages.length && !channels.length && !models.length
                      ? messages.noResults
                      : null}
              </div>
            )}
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
