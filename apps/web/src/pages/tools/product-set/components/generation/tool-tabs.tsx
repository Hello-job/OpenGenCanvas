import { Link } from '@tanstack/react-router'
import { Images, LayoutTemplate, Copy, WandSparkles, Palette } from 'lucide-react'
import { productTools, type ProductTool } from '@opengencanvas/client/lib/product-set/tools'
import { cn } from '@opengencanvas/ui/lib/utils'

const icons = [Images, LayoutTemplate, Copy, WandSparkles, Palette]
export function ProductToolTabs({
  tool,
  scopeId,
  disabled,
}: {
  tool: ProductTool
  scopeId?: string
  disabled: boolean
}) {
  return (
    <nav
      aria-label="电商工具"
      className="flex shrink-0 [scrollbar-width:thin] gap-1 overflow-x-auto px-3 pb-3 text-sm"
    >
      {productTools.map((item, index) => {
        const Icon = icons[index]
        return (
          <Link
            key={item.id}
            to={item.path}
            search={{ scopeId }}
            aria-current={item.id === tool ? 'page' : undefined}
            aria-disabled={disabled}
            tabIndex={disabled ? -1 : undefined}
            onClick={(event) => {
              if (disabled) event.preventDefault()
            }}
            className={cn(
              'inline-flex min-h-9 shrink-0 items-center gap-2 rounded-lg px-3 text-soft hover:bg-contrast/5 focus-visible:outline focus-visible:outline-contrast/30',
              item.id === tool && 'bg-surface-hover text-foreground',
              disabled && 'opacity-60',
            )}
          >
            <Icon className="size-3.5" aria-hidden />
            {item.name}
          </Link>
        )
      })}
    </nav>
  )
}
