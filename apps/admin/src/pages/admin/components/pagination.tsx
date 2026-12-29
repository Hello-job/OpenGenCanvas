import { adminMessages as messages } from '@/i18n/messages/admin'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function Pagination({
  page,
  pageSize = 20,
  total,
  hasNext,
  disabled = false,
  onChange,
}: {
  page: number
  pageSize?: number
  disabled?: boolean
  onChange: (page: number) => void
} & ({ total: number; hasNext?: never } | { total?: never; hasNext: boolean })) {
  const pages = total === undefined ? null : Math.max(1, Math.ceil(total / pageSize))
  const start = pages ? Math.max(0, Math.min(page - 1, pages - 3)) : 0
  return (
    <footer className="flex min-h-[52px] flex-wrap items-center justify-end gap-1.5 py-2 text-xs text-muted-foreground">
      {total !== undefined && <span className="me-auto">{messages.totalItems(total)}</span>}
      {pages === null && <span className="me-2 tabular-nums">{messages.pageNumber(page + 1)}</span>}
      <IconButton
        variant="outline"
        className="size-7"
        aria-label={messages.previousPage}
        disabled={disabled || page <= 0}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft aria-hidden />
      </IconButton>
      {pages !== null &&
        Array.from({ length: Math.min(3, pages) }, (_, i) => {
          const index = start + i
          return (
            <button
              key={index}
              type="button"
              className="size-7 rounded-lg border border-border text-soft hover:bg-accent aria-[current=page]:border-primary aria-[current=page]:bg-primary aria-[current=page]:text-primary-foreground"
              aria-current={page === index ? 'page' : undefined}
              aria-label={messages.pageNumber(index + 1)}
              disabled={disabled || page === index}
              onClick={() => onChange(index)}
            >
              {index + 1}
            </button>
          )
        })}
      <IconButton
        variant="outline"
        className="size-7"
        aria-label={messages.nextPage}
        disabled={disabled || !(hasNext ?? (pages !== null && page + 1 < pages))}
        onClick={() => onChange(page + 1)}
      >
        <ChevronRight aria-hidden />
      </IconButton>
    </footer>
  )
}
