import {
  ArrowUpRight,
  createLucideIcon,
  Eraser,
  ImagePlus,
  Maximize,
  MousePointer2,
  PenTool,
  Redo2,
  Type,
  Undo2,
} from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { TooltipLabel } from '@/pages/canvas/components/nodes/image/studio/ui'
import { useI18n } from '@/pages/canvas/components/nodes/image/studio/labels'
import type { EditorSession } from '../use-editor-session'
import { ShapeToolMenu } from './shape-tool-menu'

const Freehand = createLucideIcon('Freehand', [
  [
    'path',
    {
      d: 'M2 15c4-4 10-13 13-12 3 1-9 14-7 16 2 2 9-9 12-8 2 1-5 8-3 10 1 1 3-1 5-3',
      key: 'line',
    },
  ],
])
export function DrawingToolbar({
  doc,
  options,
  viewport,
  onUpload,
  onPenSelect,
}: Pick<EditorSession, 'doc' | 'options' | 'viewport'> & {
  onUpload: () => void
  onPenSelect: () => void
}) {
  const { t } = useI18n()
  const { activeTool, handleToolSelect } = options
  const tools = [
    {
      tool: 'selection',
      label: 'select',
      hint: 'selectTip',
      Icon: MousePointer2,
    },
    { tool: 'freedraw', label: 'brush', hint: 'brushTip', Icon: Freehand },
    { tool: 'text', label: 'text', hint: 'text', Icon: Type },
    { tool: 'rect' },
    { tool: 'eraser', label: 'eraser', hint: 'eraserTip', Icon: Eraser },
  ] as const
  const actions = [
    {
      label: 'arrow',
      hint: 'arrowTip',
      Icon: ArrowUpRight,
      pressed: activeTool === 'arrow',
      run: () => handleToolSelect('arrow'),
    },
    {
      label: 'pen',
      hint: 'penHint',
      Icon: PenTool,
      pressed: activeTool === 'pen',
      run: () => {
        onPenSelect()
        handleToolSelect('pen')
      },
    },
    {
      label: 'upload',
      hint: 'upload',
      Icon: ImagePlus,
      run: onUpload,
    },
    {
      label: 'undo',
      hint: 'undo',
      Icon: Undo2,
      disabled: !doc.history.canUndo,
      run: doc.history.undo,
    },
    {
      label: 'redo',
      hint: 'redo',
      Icon: Redo2,
      disabled: !doc.history.canRedo,
      run: doc.history.redo,
    },
    {
      label: 'fit',
      hint: 'fitTip',
      Icon: Maximize,
      run: () => {
        viewport.setAutoFitEnabled(true)
        viewport.scheduleFitToViewport(true, true)
      },
    },
  ] as const
  const buttonClass =
    'rounded-full text-[var(--color-foreground)] aria-pressed:bg-accent aria-pressed:text-foreground aria-disabled:cursor-default aria-disabled:opacity-35 aria-disabled:hover:bg-transparent'
  return (
    <div
      data-pan-ignore="true"
      data-slot="image-editor-tools"
      className="pointer-events-auto flex flex-col items-center gap-1 rounded-dialog border border-[var(--color-line)] bg-[var(--color-popover)] p-1 min-[440px]:flex-row min-[440px]:rounded-full"
    >
      <div className="flex items-center gap-1">
        {tools.map((item) => {
          if (item.tool === 'rect')
            return <ShapeToolMenu key={item.tool} options={options} className={buttonClass} />
          const { tool, label, hint, Icon } = item
          return (
            <TooltipLabel
              key={tool}
              content={
                tool === 'text' ? t('canvas.annotation.textHint') : t(`canvas.imageEditor.${hint}`)
              }
            >
              <Button
                size="icon"
                variant="ghost"
                className={buttonClass}
                aria-label={t(`canvas.imageEditor.${label}`)}
                aria-pressed={tool === 'text' ? undefined : activeTool === tool}
                onClick={() => handleToolSelect(tool)}
              >
                <Icon size={14} aria-hidden />
              </Button>
            </TooltipLabel>
          )
        })}
      </div>
      <div className="flex items-center gap-1 border-t border-[var(--color-line)] pt-1 min-[440px]:border-t-0 min-[440px]:border-l min-[440px]:pt-0 min-[440px]:pl-1">
        {actions.map((action) => {
          const disabled = 'disabled' in action && action.disabled
          return (
            <TooltipLabel key={action.label} content={t(`canvas.imageEditor.${action.hint}`)}>
              <Button
                size="icon"
                variant="ghost"
                className={buttonClass}
                aria-label={t(`canvas.imageEditor.${action.label}`)}
                aria-pressed={'pressed' in action ? action.pressed : undefined}
                aria-disabled={disabled || undefined}
                onClick={disabled ? undefined : action.run}
              >
                <action.Icon size={14} aria-hidden />
              </Button>
            </TooltipLabel>
          )
        })}
      </div>
    </div>
  )
}
