import { Check, ChevronUp, Circle, Minus, Shapes, Square, Star, Triangle } from 'lucide-react'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@/pages/canvas/components/nodes/image/studio/menus'
import { TooltipLabel } from '@/pages/canvas/components/nodes/image/studio/ui'
const MEDIA_TOOLBAR_MENU_ITEM_CLASS_NAME =
  'flex min-h-8 items-center gap-2 rounded-control px-2 text-sm focus:bg-muted'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import { cn } from '@openmera/ui/lib/utils'
import type { DrawingOptions } from './use-drawing-options'

const shapes = [
  ['rect', 'rectangle', Square],
  ['circle', 'circle', Circle],
  ['line', 'line', Minus],
  ['star', 'star', Star],
  ['triangle', 'triangle', Triangle],
] as const

export function ShapeToolMenu({
  options,
  className,
}: {
  options: Pick<
    DrawingOptions,
    'activeTool' | 'activeShapeType' | 'setActiveShapeType' | 'handleToolSelect'
  >
  className: string
}) {
  const { t } = useI18n()
  const { activeTool, activeShapeType, setActiveShapeType, handleToolSelect } = options
  const active = activeTool === 'rect'
  const current = shapes.find(([kind]) => kind === activeShapeType) ?? shapes[0]
  const TriggerIcon = active ? current[2] : Shapes
  return (
    <DropdownMenu
      modal={false}
      onOpenChange={(open) => {
        if (open) handleToolSelect('rect')
      }}
    >
      <TooltipLabel content={t('canvas.imageEditor.shapeTip')}>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className={cn(className, 'w-auto gap-0.5 px-1.5')}
            aria-label={t('canvas.imageEditor.drawShape')}
            aria-pressed={active}
          >
            <TriggerIcon size={14} aria-hidden />
            <ChevronUp size={14} aria-hidden />
          </Button>
        </DropdownMenuTrigger>
      </TooltipLabel>
      <DropdownMenuContent
        side="top"
        align="center"
        sideOffset={8}
        collisionPadding={8}
        className="max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-36 overflow-y-auto rounded-dialog p-1"
      >
        <DropdownMenuRadioGroup value={activeShapeType}>
          {shapes.map(([kind, label, Icon]) => (
            <DropdownMenuRadioItem
              key={kind}
              value={kind}
              onSelect={() => setActiveShapeType(kind)}
              className={cn(
                MEDIA_TOOLBAR_MENU_ITEM_CLASS_NAME,
                'focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring',
              )}
            >
              <Icon aria-hidden />
              {t(`canvas.imageEditor.${label}`)}
              {activeShapeType === kind && <Check className="ml-auto" aria-hidden />}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
