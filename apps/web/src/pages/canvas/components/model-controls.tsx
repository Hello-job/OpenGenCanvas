import { ModelSelectItem } from '@openmera/ui/components/platform/tool-model-picker'
import {
  selectModel,
  modelChoices,
  getModel,
  modelIssues,
  selectableFields,
  parameterSummary,
  type ModelTemplate,
  type ParameterValue,
} from '@openmera/client/lib/models/parameters'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { Alert } from '@openmera/ui/components/ui/alert'
import { useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { ModelIcon } from '@openmera/ui/components/icons/model-icon'
import { useCanvasModels, useCanvasHistory } from '@/pages/canvas/hooks/use-canvas-data'
import { useEffect, useState, type ReactNode } from 'react'
import { Select, SelectTrigger, SelectContent } from '@openmera/ui/components/ui/beui/select'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { ParameterControl } from '@/pages/canvas/components/parameter-control'
import { RatioSymbol } from '@openmera/ui/components/ui/ratio-symbol'
import { cn } from '@openmera/ui/lib/utils'
import * as Popover from '@openmera/ui/components/ui/beui/popover'
import { ChevronDown, SlidersHorizontal } from 'lucide-react'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { createCanvasEditor } from '@/pages/canvas/editor/editor'

type Store = ReturnType<typeof createCanvasEditor>
export function ModelControls({
  node,
  store,
  modelKind,
  expanded = false,
  children,
  onModelChange,
  onParameterChange,
  disabled = false,
  portalZIndex,
  allowedModelIds,
  parameterSummarySuffix,
  parameterControls,
}: {
  node: CanvasNode
  store: Store
  modelKind: ModelTemplate['kind']
  expanded?: boolean
  children?: ReactNode
  onModelChange?: (modelId: string) => void
  onParameterChange?: (key: string, value: ParameterValue) => void
  disabled?: boolean
  portalZIndex?: number
  allowedModelIds?: string[]
  parameterSummarySuffix?: string
  parameterControls?: ReactNode
}) {
  const [open, setOpen] = useState<'models' | 'parameters' | null>(null)
  const history = useCanvasHistory(store)
  const writable = useCanvasNodeWritable(node.id)
  useEffect(() => {
    if (!writable || disabled) setOpen(null)
  }, [writable, disabled])
  const { catalog, catalogStatus } = useCanvasModels(store)
  const settings = node.data.generation,
    candidate = getModel(settings?.modelId, catalog),
    model =
      candidate?.kind === modelKind &&
      (modelKind !== 'audio' || candidate.audioMode === (node.data.audio?.mode ?? 'tts'))
        ? candidate
        : undefined
  const issues = model && settings ? modelIssues(model, settings) : []
  const models = catalog.filter(
    (item) =>
      (!allowedModelIds || allowedModelIds.includes(item.id)) &&
      item.kind === modelKind &&
      (modelKind !== 'audio' || item.audioMode === (node.data.audio?.mode ?? 'tts')),
  )
  const confirmMigration = useAppConfirmation()
  async function updateSpecification(target: ModelTemplate) {
    if (!settings || !writable || disabled) return
    const next = selectModel(settings, target)
    const changes = Object.entries(settings.parameters)
      .filter(([key, value]) => next.parameters[key] !== value)
      .map(
        ([key, value]) =>
          key + ' · ' + String(value) + ' → ' + String(next.parameters[key] ?? '移除'),
      )
    if (
      changes.length &&
      !(await confirmMigration({
        title: '确认迁移规格',
        description: changes.join('、'),
        confirmLabel: '迁移',
      }))
    )
      return
    if (onModelChange) onModelChange(target.id)
    else store.commands.setModel(node.id, target.id)
  }
  const { options, selectedLabel } = modelChoices(models, model)
  return (
    <div className="flex flex-wrap items-center gap-1 text-sm text-foreground" data-canvas-controls>
      <Select
        value={model?.id ?? ''}
        disabled={!writable || disabled}
        open={open === 'models'}
        onOpenChange={(value) => setOpen(value ? 'models' : null)}
        onValueChange={(value) => {
          if (writable && !disabled) {
            if (onModelChange) onModelChange(value)
            else store.commands.setModel(node.id, value)
          }
        }}
        className="max-w-[min(240px,calc(100%_-_40px))]"
      >
        <SelectTrigger
          aria-label="选择模型"
          className="h-8 border-0 bg-transparent text-foreground"
        >
          <ModelIcon model={model} />
          <span className="truncate">
            {selectedLabel || (settings ? '模型不可用' : '选择模型')}
          </span>
        </SelectTrigger>
        <SelectContent className="w-80">
          {options.map((option) => (
            <ModelSelectItem key={option.item.id} option={option} />
          ))}
          {!models.length && (
            <div className="px-2 py-3 text-muted-foreground">{catalogStatus || '暂无可用模型'}</div>
          )}
        </SelectContent>
      </Select>
      {((model && settings) || parameterControls) && (
        <>
          <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-contrast/10" />
          <Popover.Root
            open={open === 'parameters'}
            onOpenChange={(value) => {
              setOpen(value ? 'parameters' : null)
              if (!value) store.commands.endHistory()
            }}
          >
            <Tooltip content={issues.length ? '请调整不兼容的参数' : null}>
              <Popover.Trigger asChild>
                <Button
                  variant="ghost"
                  size="sm"
                  pressScale={1}
                  className={cn(
                    'group max-w-full min-w-0 flex-none gap-1 rounded-lg px-2 font-normal hover:bg-surface-hover data-[state=open]:bg-surface-hover [&>span]:truncate [&>svg]:shrink-0',
                    issues.length ? 'text-warning' : 'text-soft',
                  )}
                  disabled={!writable || disabled}
                  aria-label="生成参数"
                >
                  {typeof settings?.parameters.ratio === 'string' &&
                  /^\d+:\d+$/.test(settings.parameters.ratio) ? (
                    <RatioSymbol value={settings.parameters.ratio} />
                  ) : (
                    <SlidersHorizontal size={14} />
                  )}
                  <span>
                    {[
                      model && settings && parameterSummary(model, settings),
                      parameterSummarySuffix,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  <ChevronDown
                    size={14}
                    className="transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                  />
                </Button>
              </Popover.Trigger>
            </Tooltip>
            <Popover.Portal>
              <Popover.Content
                className="nodrag nowheel z-[90] flex max-h-[min(408px,var(--radix-popover-content-available-height))] w-[340px] max-w-[calc(100vw-24px)] flex-col gap-2 overflow-y-auto overscroll-contain rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm shadow-panel"
                style={portalZIndex ? { zIndex: portalZIndex } : undefined}
                side="bottom"
                align="start"
                sideOffset={4}
                collisionPadding={12}
                avoidCollisions
                updatePositionStrategy="always"
                hideWhenDetached={!expanded}
                onKeyDown={(event) => event.stopPropagation()}
                aria-label="生成参数"
                data-canvas-controls
              >
                {issues.length > 0 && (
                  <Alert>
                    <span>
                      {issues.includes('revision')
                        ? '模型参数版本已变更'
                        : '参数组合不支持，请调整'}
                    </span>
                    {model && issues.includes('revision') && (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        onClick={() => void updateSpecification(model)}
                      >
                        更新规格
                      </Button>
                    )}
                  </Alert>
                )}
                {parameterControls}
                {selectableFields(model, settings?.parameters)
                  .filter(
                    (field) =>
                      !(model?.supportsVoiceLibrary && field.key === 'voice') &&
                      !(
                        model?.audioMode === 'music' &&
                        field.key === 'duration' &&
                        settings?.parameters.custom !== true
                      ),
                  )
                  .map((field) => (
                    <ParameterControl
                      key={`${model?.id}:${field.key}`}
                      field={field}
                      value={settings?.parameters[field.key]}
                      change={(value) => {
                        if (writable && !disabled) {
                          if (onParameterChange) onParameterChange(field.key, value)
                          else store.commands.setParameter(node.id, field.key, value)
                        }
                      }}
                      onBegin={history.begin}
                      onEnd={history.end}
                    />
                  ))}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}
      {children}
    </div>
  )
}
