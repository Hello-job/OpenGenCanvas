import { adminMessages as messages } from '@/i18n/messages/admin'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { ChevronLeft, ChevronRight } from 'lucide-react'

export function Pagination({
  page,
  total,
  hasNext,
  disabled = false,
  onChange,
}: {
  page: number
  disabled?: boolean
  onChange: (page: number) => void
} & ({ total: number; hasNext?: never } | { total?: never; hasNext: boolean })) {
  const pages = total === undefined ? null : Math.max(1, Math.ceil(total / 20))
  return (
    <footer className="flex min-h-[52px] flex-wrap items-center justify-end gap-1.5 py-2 text-xs text-muted-foreground">
      {total !== undefined && <span className="me-auto">{messages.totalItems(total)}</span>}
      <span className="me-2 tabular-nums">
        {pages === null ? messages.pageNumber(page + 1) : `${page + 1} / ${pages}`}
      </span>
      <IconButton
        variant="outline"
        className="size-7"
        aria-label={messages.previousPage}
        disabled={disabled || page <= 0}
        onClick={() => onChange(page - 1)}
      >
        <ChevronLeft aria-hidden />
      </IconButton>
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
