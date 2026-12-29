import { Palette } from 'lucide-react'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { cn } from '@opengencanvas/ui/lib/utils'
import type { usePropertyMenu } from './use-property-menu'

export function StrokeColorButton({
  menu,
  color,
}: {
  menu: ReturnType<typeof usePropertyMenu>
  color: string
}) {
  const { t } = useI18n()
  return (
    <button
      type="button"
      {...menu.triggerProps}
      onClick={menu.toggle}
      aria-label={t('canvas.imageEditor.customColor')}
      aria-expanded={menu.open}
      className={cn(
        'relative flex size-8 items-center justify-center rounded-full transition-colors duration-300',
        menu.open ? 'text-foreground' : 'text-soft hover:text-foreground',
      )}
    >
      <Palette size={14} aria-hidden />
      <span
        className="absolute right-1 bottom-1 size-3 rounded-full border border-white"
        style={{ backgroundColor: color }}
      />
    </button>
  )
}
