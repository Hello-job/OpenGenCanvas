import { billing } from '@/i18n/messages/billing'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { ModelOptionContent } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { useRef, useState, useContext } from 'react'
import { Check, ChevronDown, Circle, Image, Clapperboard, AudioLines, X } from 'lucide-react'
import { AgentIcon } from '@/components/icons/agent-icon'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from '@/components/ui/beui/popover-morph'
import { RadioGroup, RadioGroupItem } from '@/components/ui/beui/radio'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import { useAgentMediaModels } from '@/pages/agent/hooks/use-agent-media'
import type {
  CreativeSkill,
  AgentMediaOptions,
  AgentCatalog,
} from '@opengencanvas/client/types/agent'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { SkillPicker } from './skill-picker'
import { AgentReasoningControl } from '@/pages/agent/components/composer/agent-reasoning-control'
import { AgentImageParameters } from '@/pages/agent/components/composer/agent-image-parameters'
import { HomeGenerationPreference } from './home-generation-preference'
import { AgentChatModelPicker } from './agent-chat-model-picker'
import { agentMessages } from '@/i18n/messages/agent'
import { agentImageSelection } from '@/pages/agent/utils/media-selection'

export function AgentComposerControls({
  userId,
  skills,
  skillId,
  onSkillChange,
  media,
  onMediaChange,
  model,
  chatModels,
  onSelectChatModel,
  home = false,
  chatModelLocked,
  chatMenuOpen,
  onChatMenuOpenChange,
  disabled,
}: {
  userId: string
  skills: CreativeSkill[]
  skillId: string
  onSkillChange: (id: string) => void
  media: AgentMediaOptions
  onMediaChange: (value: AgentMediaOptions) => void
  model?: AgentCatalog['models'][number]
  disabled: boolean
  chatModels: AgentCatalog['models']
  onSelectChatModel: (id: string, effort: AgentMediaOptions['reasoningEffort']) => void
  home?: boolean
  chatModelLocked: boolean
  chatMenuOpen: boolean
  onChatMenuOpenChange: (open: boolean) => void
}) {
  const [open, setOpen] = useState<string | null>(null)
  const permissionTrigger = useRef<HTMLButtonElement>(null)
  const persistence = useContext(PersistenceContext)
  const catalog = useAgentMediaModels(userId, persistence?.controller.canvasId)
  const selectedCount =
    (media.imageModels?.length ?? Number(!!media.image)) +
    (media.videoModels?.length ?? Number(!!media.video)) +
    (media.audioModels?.length ?? 0)
  const skillControl = (
    <SkillPicker
      skills={skills}
      value={skillId}
      onChange={onSkillChange}
      styleId={media.skillStyleId}
      onStyleChange={(skillStyleId) => onMediaChange({ ...media, skillStyleId })}
      disabled={disabled}
      open={open === 'skill'}
      onOpenChange={(value) => setOpen(value ? 'skill' : null)}
    />
  )
  const { options, selectedLabel } = modelChoices(chatModels, model)
  const chatModelControl = chatModelLocked ? (
    <span
      className="flex min-h-8 max-w-28 min-w-0 items-center gap-1 truncate px-1 text-sm text-soft sm:max-w-48"
      aria-label={agentMessages.chatModel.bound(selectedLabel)}
      title={selectedLabel || agentMessages.chatModel.unavailable}
    >
      <ModelIcon model={model} />
      <span className="truncate">{selectedLabel || agentMessages.chatModel.title}</span>
    </span>
  ) : (
    <AgentChatModelPicker
      options={options}
      selectedLabel={selectedLabel}
      model={model}
      effort={media.reasoningEffort}
      onSelect={onSelectChatModel}
      home={home}
      disabled={disabled}
      open={chatMenuOpen}
      onOpenChange={onChatMenuOpenChange}
    />
  )
  const advancedControls = (
    <div
      role="group"
      aria-label="执行选项"
      className="@container/controls flex min-w-0 flex-1 items-center gap-0.5"
    >
      {!home && chatModelControl}
      <MorphPopover
        open={open === 'media'}
        onOpenChange={(value) => setOpen(value ? 'media' : null)}
      >
        <MorphPopoverTrigger>
          <Button
            variant="ghost"
            size="sm"
            disabled={disabled}
            aria-label={`生成模型${selectedCount ? `，已选 ${selectedCount} 项` : ''}`}
            className="shrink-0 gap-1.5 rounded-lg px-1 whitespace-nowrap text-soft hover:bg-contrast/5 min-[360px]:px-2"
          >
            <AgentIcon name="model" />
            媒体
          </Button>
        </MorphPopoverTrigger>
        <MorphPopoverContent
          side="top"
          align="end"
          className="w-[min(360px,calc(100vw-24px))] bg-popover p-2"
        >
          <Tabs defaultValue="image" variant="segment">
            <TabsList aria-label="生成模型类型" className="w-full rounded-lg bg-muted p-0.5">
              <TabsTrigger
                value="image"
                icon={<Image className="size-3.5" />}
                wrapperClassName="flex-1"
                className="min-h-8 w-full [&_[data-tabs-label]]:text-foreground"
                indicatorClassName="rounded-lg border border-foreground/15 bg-surface-hover"
              >
                图片
              </TabsTrigger>
              <TabsTrigger
                value="video"
                icon={<Clapperboard className="size-3.5" />}
                wrapperClassName="flex-1"
                className="min-h-8 w-full [&_[data-tabs-label]]:text-foreground"
                indicatorClassName="rounded-lg border border-foreground/15 bg-surface-hover"
              >
                视频
              </TabsTrigger>
              <TabsTrigger
                value="audio"
                icon={<AudioLines className="size-3.5" />}
                wrapperClassName="flex-1"
                className="min-h-8 w-full [&_[data-tabs-label]]:text-foreground"
                indicatorClassName="rounded-lg border border-foreground/15 bg-surface-hover"
              >
                音频
              </TabsTrigger>
            </TabsList>
            {(['image', 'video', 'audio'] as const).map((kind) => {
              const key =
                kind === 'image' ? 'imageModels' : kind === 'audio' ? 'audioModels' : 'videoModels'
              const selections = media[key] ?? []
              const models = catalog.data?.models.filter((model) => model.kind === kind) ?? []
              const enabled = models.filter((model) => model.canGenerate)
              const allSelected =
                enabled.length > 0 &&
                enabled.every((model) =>
                  selections.some(
                    (selection) =>
                      selection.id === model.id && selection.revision === model.revision,
                  ),
                )
              return (
                <TabsContent
                  key={kind}
                  value={kind}
                  className="mt-1 h-72 max-h-[calc(100dvh-16rem)] overflow-y-auto overscroll-contain"
                >
                  {catalog.isPending && (
                    <p role="status" className="p-2 text-soft">
                      读取模型…
                    </p>
                  )}
                  {catalog.isError && (
                    <FormError>
                      模型读取失败{' '}
                      <Button size="sm" variant="ghost" onClick={() => void catalog.refetch()}>
                        重新读取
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
                            {allSelected ? '取消全选' : '全选'}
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
                                          ...selections.filter(
                                            (selection) => selection.id !== model.id,
                                          ),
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
                                      暂不支持执行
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
                            aria-label="移除不可用模型"
                            onClick={() =>
                              onMediaChange({
                                ...media,
                                [key]: selections.filter((item) => item.id !== selection.id),
                              })
                            }
                          >
                            已选模型已停用 <X className="size-3.5" />
                          </Button>
                        ))}
                      {!models.length && (
                        <p className="p-2 text-soft">
                          暂无已启用的
                          {kind === 'image' ? '图片' : kind === 'audio' ? '音频' : '视频'}模型
                        </p>
                      )}
                    </>
                  )}
                </TabsContent>
              )
            })}
          </Tabs>
        </MorphPopoverContent>
      </MorphPopover>
      {!home && skillControl}
      {chatModelLocked && (
        <AgentReasoningControl
          model={model}
          value={media.reasoningEffort}
          onChange={(reasoningEffort) => onMediaChange({ ...media, reasoningEffort })}
          disabled={disabled}
          open={open === 'reasoning'}
          onOpenChange={(value) => setOpen(value ? 'reasoning' : null)}
        />
      )}
      <MorphPopover
        open={open === 'permission'}
        className="ml-auto"
        onOpenChange={(value) => setOpen(value ? 'permission' : null)}
      >
        <MorphPopoverTrigger>
          <Button
            variant="ghost"
            size="sm"
            className="shrink-0 gap-1 rounded-lg px-1 whitespace-nowrap text-soft hover:bg-contrast/5 min-[360px]:px-2"
            disabled={disabled}
            ref={permissionTrigger}
            aria-label={`执行权限：${media.permissionMode === 'automatic' ? '自动' : '询问'}`}
          >
            {media.permissionMode === 'automatic' ? '自动' : '询问'}
            <ChevronDown className={open === 'permission' ? 'size-3.5 rotate-180' : 'size-3.5'} />
          </Button>
        </MorphPopoverTrigger>
        <MorphPopoverContent
          side="top"
          align="end"
          className="w-80 max-w-[calc(100vw-24px)] bg-popover p-2"
        >
          <p className="px-3 pt-1 pb-2 text-sm text-muted-foreground">Agent 模式</p>
          <RadioGroup
            className="gap-1"
            aria-label="执行权限"
            value={media.permissionMode}
            onValueChange={(mode) => {
              if (disabled) return
              if (mode === 'manual' || mode === 'automatic')
                onMediaChange({ ...media, permissionMode: mode })
              setOpen(null)
              permissionTrigger.current?.focus()
            }}
          >
            <MenuList className="gap-1">
              <RadioGroupItem
                variant="card"
                icon={<AgentIcon name="automatic" />}
                disabled={disabled}
                value="automatic"
                label="自动"
                description={billing.auto}
              />
              <RadioGroupItem
                variant="card"
                icon={<AgentIcon name="manual" />}
                disabled={disabled}
                value="manual"
                label="询问"
                description="执行画布修改与生成前，先询问你。"
              />
            </MenuList>
          </RadioGroup>
        </MorphPopoverContent>
      </MorphPopover>
    </div>
  )
  if (!home) return advancedControls
  return (
    <div
      role="group"
      aria-label="Agent 创作设置"
      className="flex min-w-0 flex-1 flex-wrap items-center gap-0.5"
    >
      <HomeGenerationPreference
        models={catalog.data?.models ?? []}
        media={media}
        onChange={onMediaChange}
        disabled={disabled}
      >
        {advancedControls}
      </HomeGenerationPreference>
      {skillControl}
      {chatModelControl}
    </div>
  )
}
