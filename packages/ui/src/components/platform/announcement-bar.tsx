import { X } from 'lucide-react'
import type { AnnouncementContent } from '@opengencanvas/client/types/announcement'
import { Button, ButtonLink } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'

export function AnnouncementBar({
  content,
  onDismiss,
}: {
  content: AnnouncementContent
  onDismiss?: () => void
}) {
  return (
    <section
      aria-label={onDismiss ? 'Site announcement' : '公告预览'}
      className={cn(
        '@container shrink-0 bg-[#222] text-sm text-white',
        content.style === 'gradient' &&
          'bg-[radial-gradient(ellipse_at_38%_120%,#673b32,transparent_58%),radial-gradient(ellipse_at_68%_-20%,#334454,transparent_52%)]',
      )}
    >
      <div
        className={cn(
          'grid min-h-12 grid-cols-[minmax(0,1fr)] items-center gap-2 px-3 py-2',
          content.dismissible &&
            'grid-cols-[minmax(0,1fr)_auto] @lg:grid-cols-[2rem_minmax(0,1fr)_2rem] pointer-coarse:@lg:grid-cols-[2.75rem_minmax(0,1fr)_2.75rem]',
        )}
      >
        <div
          className={cn(
            'flex min-w-0 flex-wrap items-center justify-center gap-x-3 gap-y-1.5',
            content.dismissible && '@lg:col-start-2',
          )}
        >
          <p className="max-w-full text-center leading-5 font-medium wrap-anywhere" dir="auto">
            {content.message}
          </p>
          {content.link && (
            <ButtonLink
              variant="outline"
              size="sm"
              href={onDismiss ? content.link.href : undefined}
              className="h-auto min-h-8 max-w-full border-white/40 py-1 text-center wrap-anywhere text-white hover:border-white/65 hover:bg-white/10 focus-visible:outline-white pointer-coarse:min-h-11"
            >
              {content.link.label}
            </ButtonLink>
          )}
        </div>
        {content.dismissible && (
          <Button
            variant="ghost"
            size="icon"
            aria-label={onDismiss ? 'Dismiss announcement' : '关闭公告'}
            disabled={!onDismiss}
            onClick={onDismiss}
            className="self-start text-white/70 hover:bg-white/10 hover:text-white focus-visible:outline-white disabled:opacity-100 pointer-coarse:size-11"
          >
            <X className="size-3.5" aria-hidden />
          </Button>
        )}
      </div>
    </section>
  )
}
