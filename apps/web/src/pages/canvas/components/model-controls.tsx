import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import {
  selectModel,
  modelChoices,
  getModel,
  modelIssues,
  selectableFields,
  parameterSummary,
  type ModelTemplate,
  type ParameterValue,
} from '@opengencanvas/client/lib/models/parameters'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useCanvasNodeWritable } from '@/pages/canvas/components/context'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { useCanvasModels, useCanvasHistory } from '@/pages/canvas/hooks/use-canvas-data'
import { useEffect, useState, type ReactNode } from 'react'
import { Select, SelectTrigger, SelectContent } from '@opengencanvas/ui/components/ui/beui/select'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ParameterControl } from '@/pages/canvas/components/parameter-control'
import { TextAssistant } from './text-assistant'
import { RatioSymbol } from '@opengencanvas/ui/components/ui/ratio-symbol'
import { cn } from '@opengencanvas/ui/lib/utils'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { ChevronDown, PanelsTopLeft, SlidersHorizontal, Volume2, VolumeX } from 'lucide-react'
import { canvasMessages } from '@/i18n/messages/canvas'
import { videoParameterFields } from '../editor/video/reference-mode'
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
  modeControl,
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
  modeControl?: ReactNode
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
  const fields = selectableFields(model, settings?.parameters)
  const video = modelKind === 'video'
  const visibleFields =
    video && model?.supportsSeedanceDraft
      ? videoParameterFields(fields, node.data.authoring?.videoMode)
      : fields
  const audio = video ? settings?.parameters.audio : undefined
  const sound = canvasMessages.promptControls
  const summary =
    model && settings
      ? parameterSummary(model, settings).replace(/\badaptive\b/, sound.adaptive)
      : undefined
  const description = [summary, parameterSummarySuffix].filter(Boolean).join(' · ')
  return (
    <div
      className={cn(
        'flex min-w-0 flex-wrap items-center gap-1 text-sm text-foreground',
        modeControl && 'gap-0.5 min-[680px]:flex-nowrap',
      )}
      data-canvas-controls
    >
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
        className={modeControl ? 'max-w-40 min-w-0 shrink' : 'max-w-[min(240px,calc(100%_-_40px))]'}
      >
        <SelectTrigger
          aria-label="选择模型"
          className={cn(
            'h-8 border-0 bg-transparent text-foreground',
            modeControl && 'gap-1 px-1.5',
          )}
        >
          <ModelIcon model={model} />
          <span className="truncate" title={modeControl ? selectedLabel : undefined}>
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
      {modeControl}
      {((model && settings) || parameterControls) && (
        <>
          {!modeControl && (
            <span aria-hidden="true" className="mx-0.5 h-3 w-px shrink-0 bg-contrast/10" />
          )}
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
                    'group max-w-full min-w-0 gap-1.5 rounded-lg px-2 font-normal hover:bg-surface-hover data-[state=open]:bg-surface-hover [&>span]:truncate [&>svg]:shrink-0',
                    modeControl
                      ? 'shrink gap-1 px-1.5 text-[13px] text-foreground min-[680px]:min-w-32'
                      : video
                        ? 'shrink'
                        : 'flex-none',
                    issues.length ? 'text-warning' : !modeControl && 'text-soft',
                  )}
                  disabled={!writable || disabled}
                  aria-label="生成参数"
                  title={modeControl ? description : undefined}
                >
                  {typeof settings?.parameters.ratio === 'string' &&
                  /^\d+:\d+$/.test(settings.parameters.ratio) ? (
                    <RatioSymbol value={settings.parameters.ratio} />
                  ) : modeControl ? (
                    <PanelsTopLeft size={14} />
                  ) : (
                    <SlidersHorizontal size={14} />
                  )}
                  <span>
                    {modeControl
                      ? description.split(' · ').map((part, index) => (
                          <span
                            key={index}
                            className="ml-1.5 border-l border-contrast/15 pl-1.5 first:ml-0 first:border-0 first:pl-0"
                          >
                            {part.replace(/^(\d+)秒$/, '$1s').replace(/^(\d+)p$/, '$1P')}
                          </span>
                        ))
                      : description}
                  </span>
                  {typeof audio === 'boolean' &&
                    (audio ? (
                      <Volume2 size={15} aria-label={sound.audioOn} />
                    ) : (
                      <VolumeX size={15} aria-label={sound.audioOff} />
                    ))}
                  <ChevronDown
                    size={14}
                    className="transition-transform duration-150 group-data-[state=open]:rotate-180 motion-reduce:transition-none"
                  />
                </Button>
              </Popover.Trigger>
            </Tooltip>
            <Popover.Portal>
              <Popover.Content
                className={cn(
                  'nodrag nowheel z-[90] flex w-[340px] max-w-[calc(100vw-24px)] flex-col gap-2 overflow-y-auto overscroll-contain rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-sm shadow-panel',
                  modeControl && 'rounded-[var(--radius-menu)]',
                  video
                    ? 'max-h-[min(560px,var(--radix-popover-content-available-height))]'
                    : 'max-h-[min(408px,var(--radix-popover-content-available-height))]',
                )}
                style={portalZIndex ? { zIndex: portalZIndex } : undefined}
                cornerRadius={modeControl ? 'menu' : undefined}
                side={modeControl ? 'top' : 'bottom'}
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
                {!video && parameterControls}
                {visibleFields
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
                      compactSlider={!!modeControl}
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
                {video && parameterControls}
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        </>
      )}
      {modeControl ? (
        <div className="ml-auto flex max-w-full shrink-0 flex-wrap items-center justify-end gap-0.5 min-[680px]:max-w-[46%]">
          <TextAssistant node={node} />
          {children}
        </div>
      ) : (
        children
      )}
    </div>
  )
}
