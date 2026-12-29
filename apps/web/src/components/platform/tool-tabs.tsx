import { Link, useSearch } from '@tanstack/react-router'
import { cn } from '@opengencanvas/ui/lib/utils'
import { ChevronRight, LayoutGrid } from 'lucide-react'
import { StageIcon } from '@opengencanvas/ui/components/icons/product-icons'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'

export function ToolTabs({ active }: { active: 'image' | 'video' }) {
  const search = useSearch({ strict: false })
  const scopeId = 'scopeId' in search ? search.scopeId : undefined
  return (
    <nav aria-label="生成工具" className="flex h-8 min-w-0 shrink-0 items-center gap-1">
      {(['image', 'video'] as const).map((kind) => (
        <Link
          key={kind}
          to={kind === 'image' ? '/tools/image-generator' : '/tools/video-generator'}
          search={{ scopeId }}
          aria-current={active === kind ? 'page' : undefined}
          className={cn(
            'inline-flex min-h-8 items-center rounded-lg px-3 text-soft hover:text-contrast focus-visible:outline focus-visible:outline-contrast/40',
            active === kind && 'bg-contrast/5 font-medium text-foreground',
          )}
        >
          {kind === 'image' ? '图片' : '视频'}
        </Link>
      ))}
      <Link
        to="/workbench"
        search={{ scopeId }}
        className="inline-flex min-h-8 items-center rounded-lg px-3 text-soft hover:text-contrast"
      >
        工作台
      </Link>
      <Popover.Root>
        <Popover.Trigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="更多工具"
            className="ml-auto size-8 rounded-lg bg-contrast/5"
          >
            <ChevronRight className="size-3.5" />
          </Button>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            cornerRadius="menu"
            align="end"
            sideOffset={8}
            className="z-50 w-44 border border-border bg-popover p-2 text-sm shadow-panel"
          >
            <Link
              to="/ai-tools"
              search={{ scopeId }}
              className="flex min-h-9 items-center gap-3 rounded-lg px-3 hover:bg-contrast/5"
            >
              <LayoutGrid className="size-3.5" />
              AI 工具
            </Link>
            <Link
              to="/studio"
              className="flex min-h-9 items-center gap-3 rounded-lg px-3 hover:bg-contrast/5"
            >
              <StageIcon className="size-3.5" />
              3D-BOX
            </Link>
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
    </nav>
  )
}
