import type { ReactNode } from 'react'
import { X } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'

export function ReferenceThumbnail({
  children,
  onRemove,
  removeLabel,
  disabled = false,
}: {
  children: ReactNode
  onRemove?: () => void
  removeLabel: string
  disabled?: boolean
}) {
  return (
    <div className="group/reference relative size-16 shrink-0 rounded-lg">
      {children}
      {onRemove && (
        <span className="pointer-events-none absolute -top-1 -right-1 opacity-0 group-focus-within/reference:pointer-events-auto group-focus-within/reference:opacity-100 group-hover/reference:pointer-events-auto group-hover/reference:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100">
          <IconButton
            aria-label={removeLabel}
            disabled={disabled}
            onClick={onRemove}
            className="size-8 rounded-full p-0 text-white hover:bg-transparent"
          >
            <span className="grid size-5 place-items-center rounded-full bg-muted">
              <X />
            </span>
          </IconButton>
        </span>
      )}
    </div>
  )
}
