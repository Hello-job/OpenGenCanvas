import type { ReactNode } from 'react'
import { AudioLines, Check, Circle, Clapperboard, Image, X } from 'lucide-react'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import type { AgentMediaOptions } from '@opengencanvas/client/types/agent'
import { ModelOptionContent } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { cn } from '@opengencanvas/ui/lib/utils'
import { agentMessages } from '@/i18n/messages/agent'
import type { useAgentMediaModels } from '@/pages/agent/hooks/use-agent-media'
import { agentImageSelection } from '@/pages/agent/utils/media-selection'
import { AgentImageParameters } from './agent-image-parameters'

const messages = agentMessages.composer
const kinds = ['image', 'video', 'audio'] as const
const modelKeys = { image: 'imageModels', video: 'videoModels', audio: 'audioModels' } as const
const icons = { image: Image, video: Clapperboard, audio: AudioLines }

export type MediaModelSettings = {
  catalog: ReturnType<typeof useAgentMediaModels>
  media: AgentMediaOptions
  onMediaChange: (value: AgentMediaOptions) => void
  disabled: boolean
}

export function AgentModelTabs({
  catalog,
  media,
  onMediaChange,
  disabled,
  children,
  onTabChange,
}: MediaModelSettings & { children?: ReactNode; onTabChange?: (tab: string) => void }) {
  const combined = !!children
  return (
    <Tabs defaultValue={combined ? 'agent' : 'image'} onValueChange={onTabChange} variant="segment">
      <TabsList
        aria-label={combined ? messages.modelTypes : messages.mediaTypes}
        className={cn('w-full rounded-lg p-0.5', combined ? 'bg-contrast/5' : 'bg-muted')}
      >
        {combined && (
          <TabsTrigger
            value="agent"
            wrapperClassName="flex-1"
            className="px-1"
            indicatorClassName="bg-inset light:bg-surface"
          >
            {messages.agent}
          </TabsTrigger>
        )}
        {kinds.map((kind) => {
          const Icon = icons[kind]
          const count = media[modelKeys[kind]]?.length ?? Number(kind !== 'audio' && !!media[kind])
          return (
            <TabsTrigger
              key={kind}
              value={kind}
              icon={combined ? undefined : <Icon className="size-3.5" />}
              wrapperClassName="flex-1"
              className={combined ? 'px-1' : 'min-h-8 w-full [&_[data-tabs-label]]:text-foreground'}
              indicatorClassName={
                combined
                  ? 'bg-inset light:bg-surface'
                  : 'rounded-lg border border-foreground/15 bg-surface-hover'
              }
            >
              {messages[kind]}
              {combined && count > 0 ? ' ' + count : ''}
            </TabsTrigger>
          )
        })}
      </TabsList>
      {combined && (
        <TabsContent
          value="agent"
          className="mt-2 flex max-h-[calc(var(--radix-popover-content-available-height)-6rem)] min-h-0 flex-col-reverse"
        >
          {children}
        </TabsContent>
      )}
      {kinds.map((kind) => {
        const key = modelKeys[kind]
        const selections = media[key] ?? []
        const models = catalog.data?.models.filter((model) => model.kind === kind) ?? []
        const enabled = models.filter((model) => model.canGenerate)
        const allSelected =
          enabled.length > 0 &&
          enabled.every((model) =>
            selections.some(
              (selection) => selection.id === model.id && selection.revision === model.revision,
            ),
          )
        return (
          <TabsContent
            key={kind}
            value={kind}
            className="mt-1 h-72 max-h-[min(calc(100dvh-16rem),calc(var(--radix-popover-content-available-height,100dvh)-6rem))] overflow-y-auto overscroll-contain"
          >
            {catalog.isPending && (
              <p role="status" className="p-2 text-soft">
                {messages.loadingModels}
              </p>
            )}
            {catalog.isError && (
              <FormError>
                {messages.modelLoadFailed}{' '}
                <Button size="sm" variant="ghost" onClick={() => void catalog.refetch()}>
                  {agentMessages.workspace.reload}
                </Button>
              </FormError>
            )}
            {catalog.isSuccess && (
              <>
                {enabled.length > 0 && (
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        onMediaChange({
                          ...media,
                          [key]: allSelected
                            ? []
                            : enabled.map((model) =>
                                kind === 'image'
                                  ? agentImageSelection(
                                      model,
                                      selections.find((item) => item.id === model.id),
                                    )
                                  : { id: model.id, revision: model.revision },
                              ),
                        })
                      }
                    >
                      {allSelected ? messages.deselectAll : messages.selectAll}
                    </Button>
                  </div>
                )}
                <MenuList>
                  {modelChoices(models).options.map((option) => {
                    const model = option.item
                    const selected = selections.some(
                      (selection) =>
                        selection.id === model.id && selection.revision === model.revision,
                    )
                    return (
                      <div key={model.id}>
                        <Button
                          variant="ghost"
                          className="h-auto min-h-12 w-full justify-start gap-2 rounded-lg px-2 py-2 text-left"
                          disabled={!model.canGenerate}
                          aria-pressed={selected}
                          onClick={() =>
                            onMediaChange({
                              ...media,
                              [key]: selected
                                ? selections.filter((selection) => selection.id !== model.id)
                                : [
                                    ...selections.filter((selection) => selection.id !== model.id),
                                    kind === 'image'
                                      ? agentImageSelection(model)
                                      : { id: model.id, revision: model.revision },
                                  ],
                            })
                          }
                        >
                          <span className="min-w-0 flex-1">
                            <ModelOptionContent option={option} />
                            {!model.canGenerate && (
                              <span className="block pl-11 text-sm text-soft">
                                {messages.unsupported}
                              </span>
                            )}
                          </span>
                          <span
                            aria-hidden
                            className="flex size-8 shrink-0 items-center justify-center"
                          >
                            {selected ? (
                              <Check className="size-3.5 text-foreground" />
                            ) : (
                              <Circle className="size-3.5 text-soft" />
                            )}
                          </span>
                        </Button>
                        {kind === 'image' && selected && (
                          <AgentImageParameters
                            model={model}
                            selection={selections.find((item) => item.id === model.id)!}
                            disabled={disabled || catalog.isFetching}
                            onChange={(updated) =>
                              onMediaChange({
                                ...media,
                                imageModels: selections.map((item) =>
                                  item.id === model.id ? updated : item,
                                ),
                              })
                            }
                          />
                        )}
                      </div>
                    )
                  })}
                </MenuList>
                {selections
                  .filter(
                    (selection) =>
                      !models.some((model) => model.id === selection.id && model.canGenerate),
                  )
                  .map((selection) => (
                    <Button
                      key={selection.id}
                      variant="ghost"
                      className="min-h-8 w-full justify-between text-warning"
                      aria-label={messages.removeUnavailable}
                      onClick={() =>
                        onMediaChange({
                          ...media,
                          [key]: selections.filter((item) => item.id !== selection.id),
                        })
                      }
                    >
                      {messages.modelDisabled} <X className="size-3.5" />
                    </Button>
                  ))}
                {!models.length && (
                  <p className="p-2 text-soft">{messages.noModels(messages[kind])}</p>
                )}
              </>
            )}
          </TabsContent>
        )
      })}
    </Tabs>
  )
}
