import { useRef, useState } from 'react'
import { Box, Check, ChevronDown } from 'lucide-react'
import type { ModelOption } from '@opengencanvas/client/lib/models/parameters'
import type { AgentCatalog, AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useListbox } from '@opengencanvas/ui/hooks/beui/use-listbox'
import { cn } from '@opengencanvas/ui/lib/utils'
import { agentMessages } from '@/i18n/messages/agent'
import { useChatModelPreview } from '@/pages/agent/hooks/use-chat-model-preview'
import { reasoningSettings } from '@/pages/agent/utils/reasoning'
import { ComposerButton } from './composer-button'
import { AgentModelTabs, type MediaModelSettings } from './agent-model-tabs'
import { AgentReasoningControl } from './agent-reasoning-control'

type ChatModel = AgentCatalog['models'][number]
type Effort = AgentMediaOptions['reasoningEffort']
const messages = agentMessages.chatModel

export function AgentChatModelPicker({
  options,
  selectedLabel,
  model,
  mediaSettings,
  onSelect,
  home,
  locked,
  open,
  onOpenChange,
}: {
  options: ModelOption<ChatModel>[]
  selectedLabel: string
  model?: ChatModel
  mediaSettings: MediaModelSettings
  onSelect: (id: string, effort: Effort) => void
  home: boolean
  locked: boolean
  open: boolean
  onOpenChange: (open: boolean) => void
}) {
  // Only the selected model's effort belongs to the request. Keep other edits local to this draft.
  const [edits, setEdits] = useState(new Map<string, { revision: string; effort: Effort }>())
  const { media, onMediaChange, disabled, catalog } = mediaSettings
  const effort = media.reasoningEffort
  const blocked =
    disabled ||
    (home
      ? locked || !options.length
      : !locked && !options.length && !catalog.isError && !catalog.data?.models.length)
  const visible = open && !blocked
  const rows = locked ? options.filter(({ item }) => item.id === model?.id) : options
  const { menu, list, panel, side, previewId, previewRow, hoverRow, cancelHover } =
    useChatModelPreview(visible)
  const { activeId, onKeyDown } = useListbox({
    open: visible,
    rows: rows.map(({ item, label }) => ({ id: item.id, label })),
    selected: model?.id,
    list,
  })
  const preview = rows.find(({ item }) => item.id === previewId)
  const valueFor = (item: ChatModel) => {
    if (item.id === model?.id) return effort
    const edit = edits.get(item.id)
    return edit?.revision === item.revision ? edit.effort : undefined
  }
  const previewEffort = preview && valueFor(preview.item)
  const settings = preview && reasoningSettings(preview.item, previewEffort)
  const current = model && reasoningSettings(model, effort)
  const touch = useRef(false)
  function focusReasoning(id: string) {
    const focusSlider = () => panel.current?.querySelector<HTMLElement>('[role=slider]')?.focus()
    if (id === previewId) focusSlider()
    else {
      previewRow(id)
      requestAnimationFrame(focusSlider)
    }
  }
  function select(item: ChatModel, value: Effort) {
    if (!visible || locked) return
    if (model && model.id !== item.id) {
      setEdits(new Map(edits).set(model.id, { revision: model.revision, effort }))
    }
    onSelect(item.id, value)
  }
  const chatOptions = (
    <>
      <div
        ref={list}
        role={locked ? 'group' : 'listbox'}
        tabIndex={-1}
        aria-label={messages.title}
        className={cn(
          'flex max-h-72 min-h-0 flex-col gap-1 overflow-y-auto overscroll-contain',
          !home && 'max-h-[min(18rem,calc(var(--radix-popover-content-available-height)-6rem))]',
        )}
      >
        {rows.map(({ item, label }) => {
          const selected = item.id === model?.id
          const inspecting = item.id === previewId
          const value = valueFor(item)
          const reasoning = reasoningSettings(item, value)
          const tag = item.tags?.[0]
          return (
            <Button
              key={item.id}
              data-preview={inspecting || undefined}
              role={locked ? undefined : 'option'}
              aria-selected={locked ? undefined : selected}
              aria-expanded={locked && (reasoning || item.description) ? inspecting : undefined}
              disabled={locked && !reasoning && !item.description}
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
              onKeyDown={(event) => {
                cancelHover()
                touch.current = false
                if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
                  event.preventDefault()
                  focusReasoning(item.id)
                } else if (!locked) onKeyDown(event)
              }}
              onClick={(event) => {
                if (locked) {
                  focusReasoning(item.id)
                  return
                }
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
              {locked ? (
                <span className="ml-auto shrink-0 text-xs font-normal text-muted-foreground">
                  {agentMessages.composer.boundModel}
                </span>
              ) : (
                selected && <Check aria-hidden className="ml-auto size-3.5 shrink-0" />
              )}
            </Button>
          )
        })}
      </div>
      {preview && (settings || preview.item.description) && (
        <div
          ref={panel}
          data-preview-side={side}
          className={cn(
            side === 'inline'
              ? cn(
                  'mb-1 shrink-0 overflow-y-auto border-b border-line',
                  home
                    ? 'max-h-[calc(var(--radix-popover-content-available-height)-4rem)]'
                    : 'max-h-[calc(var(--radix-popover-content-available-height)-9rem)]',
                )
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
            <div className="flex items-center gap-2 font-medium">
              <ModelIcon model={preview.item} />
              <span className="line-clamp-2 wrap-anywhere" title={preview.label}>
                {preview.label}
              </span>
            </div>
            {preview.item.description && (
              <p className="mt-1.5 max-h-16 overflow-y-auto overscroll-contain text-xs leading-5 wrap-anywhere text-muted-foreground">
                {preview.item.description}
              </p>
            )}
            {settings && (
              <AgentReasoningControl
                key={preview.item.id}
                settings={settings}
                disabled={blocked}
                open={visible}
                onChange={(reasoningEffort) => {
                  if (locked) onMediaChange({ ...media, reasoningEffort })
                  else select(preview.item, reasoningEffort)
                }}
              />
            )}
          </div>
        </div>
      )}
    </>
  )
  const chatLabel = locked
    ? messages.bound(selectedLabel)
    : selectedLabel
      ? messages.selected(selectedLabel)
      : messages.title
  return (
    <Popover.Root open={visible} onOpenChange={onOpenChange}>
      <Popover.Trigger asChild>
        <ComposerButton
          home={home}
          disabled={blocked}
          aria-label={home ? chatLabel : agentMessages.composer.modelLabel(chatLabel)}
          title={[selectedLabel || messages.title, current?.label].filter(Boolean).join(' · ')}
          className={
            home ? 'ml-auto max-w-48 min-w-10 shrink gap-1 text-muted-foreground' : undefined
          }
          onKeyDown={(event) => {
            if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
              event.preventDefault()
              onOpenChange(true)
            }
          }}
        >
          {home ? (
            <>
              <ModelIcon model={model} />
              <span className="truncate">{selectedLabel || messages.title}</span>
              <ChevronDown aria-hidden className={cn('shrink-0', visible && 'rotate-180')} />
            </>
          ) : (
            <>
              <Box aria-hidden />
              <span className="@max-[232px]/composer:hidden">{agentMessages.composer.models}</span>
            </>
          )}
        </ComposerButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          ref={menu}
          cornerRadius="menu"
          side="top"
          align={home ? 'end' : 'start'}
          sideOffset={6}
          collisionPadding={12}
          aria-label={home ? messages.title : agentMessages.composer.modelConfig}
          onPointerLeave={(event) => {
            if (
              event.pointerType === 'mouse' &&
              side !== 'inline' &&
              !event.buttons &&
              !panel.current?.contains(document.activeElement)
            )
              previewRow(undefined)
          }}
          className={cn(
            'relative z-[1600] max-h-[var(--radix-popover-content-available-height)] max-w-[calc(100vw-24px)] border border-line bg-canvas-menu text-foreground shadow-dropdown',
            home ? 'flex w-64 flex-col-reverse p-1.5' : 'w-[400px] p-2',
          )}
        >
          {!home && (
            <p className="px-2 pt-1 pb-2 text-xs font-medium text-muted-foreground">
              {agentMessages.composer.modelConfig}
            </p>
          )}
          {home ? (
            chatOptions
          ) : (
            <AgentModelTabs {...mediaSettings} onTabChange={() => previewRow(undefined)}>
              {rows.length ? (
                chatOptions
              ) : (
                <p className="p-2 text-muted-foreground">{messages.unavailable}</p>
              )}
            </AgentModelTabs>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
}
