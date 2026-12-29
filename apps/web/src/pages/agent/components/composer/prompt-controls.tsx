import { billing } from '@/i18n/messages/billing'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { useRef, useContext } from 'react'
import { ChevronDown } from 'lucide-react'
import { AgentIcon } from '@/components/icons/agent-icon'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { cn } from '@opengencanvas/ui/lib/utils'
import {
  MorphPopover,
  MorphPopoverTrigger,
  MorphPopoverContent,
} from '@/components/ui/beui/popover-morph'
import { RadioGroup, RadioGroupItem } from '@/components/ui/beui/radio'
import { useAgentMediaModels } from '@/pages/agent/hooks/use-agent-media'
import type {
  CreativeSkill,
  AgentMediaOptions,
  AgentCatalog,
} from '@opengencanvas/client/types/agent'
import { ComposerButton } from './composer-button'
import { SkillPicker } from './skill-picker'
import { HomeGenerationPreference } from './home-generation-preference'
import { AgentChatModelPicker } from './agent-chat-model-picker'
import { AgentModelTabs } from './agent-model-tabs'
import { agentMessages } from '@/i18n/messages/agent'

const messages = agentMessages.composer

export type ComposerMenu = 'models' | 'media' | 'skill' | 'permission' | null

export function PromptControls({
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
  open,
  setOpen,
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
  open: ComposerMenu
  setOpen: (menu: ComposerMenu) => void
}) {
  const permissionTrigger = useRef<HTMLButtonElement>(null)
  const persistence = useContext(PersistenceContext)
  const catalog = useAgentMediaModels(userId, persistence?.controller.canvasId)
  const permission = messages[media.permissionMode]
  const selectedCount =
    (media.imageModels?.length ?? Number(!!media.image)) +
    (media.videoModels?.length ?? Number(!!media.video)) +
    (media.audioModels?.length ?? 0)
  const skillControl = (
    <SkillPicker
      home={home}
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
  const settings = { catalog, media, onMediaChange, disabled }
  const chatModelControl = (
    <AgentChatModelPicker
      options={options}
      selectedLabel={selectedLabel}
      model={model}
      mediaSettings={settings}
      locked={chatModelLocked}
      onSelect={onSelectChatModel}
      home={home}
      open={open === 'models'}
      onOpenChange={(value) => setOpen(value ? 'models' : null)}
    />
  )
  const advancedControls = (
    <div
      role="group"
      aria-label="执行选项"
      className={cn(
        'flex min-w-0 flex-1 items-center',
        home ? 'gap-0.5' : '@container/composer gap-1',
      )}
    >
      {home ? (
        <MorphPopover
          open={open === 'media'}
          onOpenChange={(value) => setOpen(value ? 'media' : null)}
        >
          <MorphPopoverTrigger>
            <ComposerButton
              home
              disabled={disabled}
              aria-label={messages.mediaModels(selectedCount)}
              title={messages.mediaTooltip}
            >
              <AgentIcon name="model" />
              {messages.media}
            </ComposerButton>
          </MorphPopoverTrigger>
          <MorphPopoverContent
            side="top"
            align="end"
            className="w-[min(360px,calc(100vw-24px))] bg-popover p-2"
          >
            <AgentModelTabs {...settings} />
          </MorphPopoverContent>
        </MorphPopover>
      ) : (
        <>
          {chatModelControl}
          <span aria-hidden className="h-3 w-px shrink-0 bg-contrast/15" />
          {skillControl}
        </>
      )}
      <MorphPopover
        open={open === 'permission'}
        className="ml-auto"
        onOpenChange={(value) => setOpen(value ? 'permission' : null)}
      >
        <MorphPopoverTrigger>
          <ComposerButton
            home={home}
            className={home ? 'gap-1' : 'gap-0.5 px-2'}
            disabled={disabled}
            ref={permissionTrigger}
            aria-label={messages.permission(permission)}
          >
            {!home && (
              <AgentIcon
                className="hidden @max-[232px]/composer:block"
                name={media.permissionMode}
              />
            )}
            <span className={home ? undefined : '@max-[232px]/composer:hidden'}>{permission}</span>
            <ChevronDown
              aria-hidden
              className={cn(
                !home && '@max-[232px]/composer:hidden',
                open === 'permission' && 'rotate-180',
              )}
            />
          </ComposerButton>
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
                label={messages.automatic}
                description={billing.auto}
              />
              <RadioGroupItem
                variant="card"
                icon={<AgentIcon name="manual" />}
                disabled={disabled}
                value="manual"
                label={messages.manual}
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
