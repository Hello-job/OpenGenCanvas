import { useRef, useState } from 'react'
import { Check, ChevronDown, RotateCcw } from 'lucide-react'
import type { ModelOption } from '@opengencanvas/client/lib/models/parameters'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { useListbox } from '@opengencanvas/ui/hooks/beui/use-listbox'
import { cn } from '@opengencanvas/ui/lib/utils'
import { RangeSlider } from '@/components/ui/beui/range-slider'
import { agentMessages } from '@/i18n/messages/agent'
import { useChatModelPreview } from '@/pages/agent/hooks/use-chat-model-preview'
import { reasoningSettings } from '@/pages/agent/utils/reasoning'

type ChatModel = AgentCatalog['models'][number]
type Effort = AgentMediaOptions['reasoningEffort']
const messages = agentMessages.chatModel

export function AgentChatModelPicker({
  options,
  selectedLabel,
  model,
  effort,
  onSelect,
  home,
  disabled,
  open,
  onOpenChange,
}: {
  options: ModelOption<ChatModel>[]
  selectedLabel: string
  model?: ChatModel
  effort: Effort
  onSelect: (id: string, effort: Effort) => void
  home: boolean
  disabled: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  // Only the selected model's effort belongs to the request. Keep other edits local to this draft.
  const [edits, setEdits] = useState(new Map<string, { revision: string; effort: Effort }>())
  const blocked = disabled || !options.length
  const visible = open && !blocked
  const { menu, list, panel, side, previewId, previewRow, hoverRow, cancelHover } =
    useChatModelPreview(visible)
  const { activeId, onKeyDown } = useListbox({
    open: visible,
    rows: options.map(({ item, label }) => ({ id: item.id, label })),
    selected: model?.id,
    list,
  })
  const preview = options.find(({ item }) => item.id === previewId)
  const valueFor = (item: ChatModel) => {
    if (item.id === model?.id) return effort
    const edit = edits.get(item.id)
    return edit?.revision === item.revision ? edit.effort : undefined
  }
  const settings = preview && reasoningSettings(preview.item, valueFor(preview.item))
  const current = model && reasoningSettings(model, effort)
  const touch = useRef(false)
  function focusSlider() {
    panel.current?.querySelector<HTMLElement>('[role=slider]')?.focus()
  }
  function select(item: ChatModel, value: Effort) {
    if (!visible) return
    if (model && model.id !== item.id) {
      setEdits(new Map(edits).set(model.id, { revision: model.revision, effort }))
    }
    onSelect(item.id, value)
  }
  return (
    <Popover.Root open={visible} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <Button
          variant="ghost"
          size="sm"
          disabled={blocked}
          aria-label={selectedLabel ? messages.selected(selectedLabel) : messages.title}
          title={[selectedLabel, current?.label].filter(Boolean).join(' · ')}
          className={cn(
            'min-w-10 gap-1 px-1 data-[state=open]:bg-accent data-[state=open]:text-foreground',
            home ? 'ml-auto max-w-48 sm:px-2' : 'max-w-28 sm:max-w-48',
          )}
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              onOpenChange(true)
            }
          }}
        >
          <ModelIcon model={model} />
          <span className={cn('truncate', !home && 'hidden @min-[300px]/controls:block')}>
            {selectedLabel || messages.title}
          </span>
          <ChevronDown aria-hidden className={cn('size-3.5 shrink-0', visible && 'rotate-180')} />
        </Button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={menu}
          cornerRadius="menu"
          side="top"
          align={home ? 'end' : 'start'}
          sideOffset={6}
          collisionPadding={12}
          aria-label={messages.title}
          onPointerLeave={(event) => {
            if (
              event.pointerType === 'mouse' &&
              side !== 'inline' &&
              !event.buttons &&
              !panel.current?.contains(document.activeElement)
            )
              previewRow(undefined)
          }}
          className="relative z-[1600] flex max-h-[var(--radix-popover-content-available-height)] w-64 max-w-[calc(100vw-24px)] flex-col-reverse border border-line bg-canvas-menu p-1.5 text-foreground shadow-dropdown"
        >
          <div
            ref={list}
            role="listbox"
            tabIndex={-1}
            aria-label={messages.title}
            className="flex max-h-72 min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain"
            onKeyDown={(event) => {
              cancelHover()
              touch.current = false
              if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                event.preventDefault()
                if (activeId === previewId) focusSlider()
                else {
                  previewRow(activeId)
                  requestAnimationFrame(focusSlider)
                }
              } else onKeyDown(event)
            }}
          >
            {options.map(({ item, label }) => {
              const selected = item.id === model?.id
              const inspecting = item.id === previewId
              const value = valueFor(item)
              const reasoning = reasoningSettings(item, value)
              const tag = item.tags?.[0]
              return (
                <Button
                  key={item.id}
                  data-preview={inspecting || undefined}
                  role="option"
                  aria-selected={selected}
                  data-listbox-id={item.id}
                  tabIndex={item.id === activeId ? 0 : -1}
                  variant="ghost"
                  size="sm"
                  pressScale={1}
                  className={cn(
                    'w-full shrink-0 justify-start gap-2 px-3 text-left font-medium text-foreground focus-visible:outline-offset-[-1px]',
                    selected && 'bg-contrast/5',
                    inspecting && 'bg-accent',
                  )}
                  onPointerMove={(event) => hoverRow(event, item.id)}
                  onPointerLeave={cancelHover}
                  onPointerDown={(event) => {
                    touch.current = event.pointerType === 'touch'
                  }}
                  onFocus={() => previewRow(item.id)}
                  onClick={(event) => {
                    select(item, value)
                    if (
                      event.detail &&
                      (touch.current || side === 'inline') &&
                      reasoning &&
                      !selected
                    ) {
                      previewRow(item.id)
                    } else onOpenChange(false)
                  }}
                >
                  <ModelIcon model={item} />
                  <span className="truncate" title={label}>
                    {label}
                  </span>
                  {reasoning && (
                    <span className="shrink-0 text-xs font-normal text-muted-foreground">
                      {reasoning.label}
                    </span>
                  )}
                  {tag && (
                    <span
                      className="max-w-14 truncate rounded-md bg-contrast/5 px-1.5 text-xs leading-4 text-soft"
                      title={item.tags?.join(' · ')}
                    >
                      {tag}
                    </span>
                  )}
                  {selected && <Check aria-hidden className="ml-auto size-3.5 shrink-0" />}
                </Button>
              )
            })}
          </div>
          {preview && (settings || preview.item.description) && (
            <div
              ref={panel}
              className={cn(
                side === 'inline'
                  ? 'mb-1 max-h-[calc(var(--radix-popover-content-available-height)-4rem)] shrink-0 overflow-y-auto border-b border-line'
                  : 'absolute w-[244px]',
                side === 'left' && 'right-full pr-1',
                side === 'right' && 'left-full pl-1',
              )}
            >
              <div
                className={cn(
                  'px-3 py-2.5',
                  side !== 'inline' &&
                    'rounded-[var(--radius-menu)] border border-line bg-canvas-menu shadow-dropdown',
                )}
              >
                <ChatModelDetails
                  option={preview}
                  settings={settings}
                  disabled={blocked}
                  onChange={(value) => select(preview.item, value)}
                  onReset={() => {
                    focusSlider()
                    select(preview.item, settings?.defaultEffort)
                  }}
                />
              </div>
            </div>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}

function ChatModelDetails({
  option,
  settings,
  disabled,
  onChange,
  onReset,
}: {
  option: ModelOption<ChatModel>
  settings: ReturnType<typeof reasoningSettings>
  disabled: boolean
  onChange: (value: Effort) => void
  onReset: () => void
}) {
  return (
    <>
      <div className="flex items-center gap-2 font-medium">
        <ModelIcon model={option.item} />
        <span className="line-clamp-2 wrap-anywhere" title={option.label}>
          {option.label}
        </span>
      </div>
      {option.item.description && (
        <p className="mt-1.5 max-h-16 overflow-y-auto overscroll-contain text-xs leading-5 wrap-anywhere text-muted-foreground">
          {option.item.description}
        </p>
      )}
      {settings && (
        <div className="mt-2 border-t border-line pt-1" data-reasoning-level={settings.current}>
          <div className="mb-1 flex min-h-8 items-center gap-1 text-xs font-medium">
            <span className="mr-auto">{messages.reasoning}</span>
            {settings.current !== settings.defaultEffort && (
              <IconButton
                aria-label={messages.reset}
                disabled={disabled}
                className="size-8 text-muted-foreground"
                onClick={onReset}
              >
                <RotateCcw />
              </IconButton>
            )}
            <span>{settings.label}</span>
          </div>
          <RangeSlider
            key={option.item.id}
            {...settings.slider}
            disabled={disabled}
            onValueChange={(position) => onChange(settings.levels[position])}
            className="h-8 bg-accent focus-within:ring-1 focus-within:ring-ring"
            fillClassName="bg-foreground/5 bg-[radial-gradient(var(--color-muted-foreground)_0.65px,transparent_0.8px)] bg-size-[5px_5px] opacity-50"
            thumbClassName="-ml-0.5 size-2 bg-foreground"
          />
        </div>
      )}
    </>
  )
}
