import type { ReactNode } from 'react'
import { Pencil } from 'lucide-react'

export function MediaCard({
  name,
  meta,
  status,
  label,
  disabled,
  onEdit,
  children,
}: {
  name: string
  meta: ReactNode
  status?: ReactNode
  label: string
  disabled: boolean
  onEdit: () => void
  children: ReactNode
}) {
  return (
    <article className="admin-media-card relative min-w-0">
      <div className="admin-media-preview grid aspect-video place-items-center overflow-hidden rounded-menu bg-field">
        {children}
      </div>
      <div className="mt-2.5 flex items-center gap-2">
        <h2 className="min-w-0 flex-1 truncate text-sm" title={name}>
          {name}
        </h2>
        {status}
        <button
          type="button"
          disabled={disabled}
          onClick={onEdit}
          aria-label={label}
          className="admin-media-edit hover:text-admin-emphasis text-muted-foreground after:absolute after:inset-0 after:rounded-menu disabled:cursor-not-allowed disabled:opacity-40"
        >
          <Pencil className="size-3.5" aria-hidden />
        </button>
      </div>
      <div className="mt-1 flex flex-wrap items-center justify-between gap-x-2 text-xs text-muted-foreground">
        {meta}
      </div>
    </article>
  )
}
