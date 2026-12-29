import { skillSeries } from '@opengencanvas/client/i18n/messages/creative-skills'
import { useCurrentEditor } from '@tiptap/react'
import { useRef, useState, type RefObject } from 'react'
import { Info, Plus, Puzzle, Search } from 'lucide-react'
import { AgentIcon } from '@/components/icons/agent-icon'
import { agentMessages } from '@/i18n/messages/agent'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { Tabs, TabsList, TabsTrigger, TabsContent } from '@opengencanvas/ui/components/ui/beui/tabs'
import {
  Combobox,
  ComboboxInput,
  ComboboxList,
  ComboboxItem,
  ComboboxEmpty,
} from '@opengencanvas/ui/components/ui/beui/combobox'
import { SkillStylePicker } from './skill-style-picker'
import { ComposerButton } from './composer-button'
import { useComboboxContext } from '@opengencanvas/ui/components/ui/beui/combobox/context'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'
import { SkillCover } from '@opengencanvas/ui/components/skills/skill-cover'

const filters = [
  ['all', '全部'],
  ['featured', '精选'],
  ...skillSeries,
  ['drama', '短剧漫剧'],
  ['film', '专业影视'],
  ['animation', '动画'],
  ['ecommerce', '电商'],
] as const

export function SkillPicker({
  home,
  skills,
  value,
  onChange,
  open,
  onOpenChange,
  disabled,
  styleId,
  onStyleChange,
}: {
  home: boolean
  skills: CreativeSkill[]
  value: string
  onChange: (id: string) => void
  open: boolean
  onOpenChange: (open: boolean) => void
  disabled: boolean
  styleId?: string
  onStyleChange: (id?: string) => void
}) {
  const [configureId, setConfigureId] = useState<string | null>(null)
  const configuring = skills.find((skill) => skill.id === configureId)
  const selected = skills.find((skill) => skill.id === value)
  const messages = agentMessages.composer
  const trigger = useRef<HTMLButtonElement>(null)
  const { editor } = useCurrentEditor()
  const returnToPrompt = useRef(false)
  const search = useRef<HTMLInputElement>(null)
  const focusPrompt = () => {
    // Native focus can put the browser caret before the token despite the editor selection.
    if (editor && !editor.isDestroyed && editor.isEditable)
      editor.commands.focus(null, { scrollIntoView: false })
  }
  return (
    <>
      <Popover.Root open={open} onOpenChange={onOpenChange}>
        <Popover.Trigger asChild>
          <ComposerButton
            home={home}
            ref={trigger}
            disabled={disabled}
            aria-label={selected ? messages.selectedSkill(selected.name) : messages.selectSkill}
            title={selected ? messages.skillTooltip(selected.name) : messages.selectSkill}
          >
            {home ? <AgentIcon name="skill" /> : <Puzzle aria-hidden />}
            <span className={home ? undefined : '@max-[232px]/composer:hidden'}>
              {messages.skills}
            </span>
          </ComposerButton>
        </Popover.Trigger>
        <Popover.Portal>
          <Popover.Content
            side="top"
            align="end"
            sideOffset={12}
            collisionPadding={12}
            aria-label={messages.selectSkill}
            className="z-[110] w-[min(440px,calc(100vw-24px))] rounded-[var(--radius-dialog)] border border-border bg-popover p-3 text-foreground shadow-panel"
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              const source = document.activeElement
              returnToPrompt.current =
                source !== trigger.current && !!trigger.current?.form?.contains(source)
              search.current?.focus({ preventScroll: true })
            }}
            onCloseAutoFocus={(event) => {
              event.preventDefault()
              if (document.activeElement !== document.body) return
              if (returnToPrompt.current) focusPrompt()
              else trigger.current?.focus({ preventScroll: true })
            }}
          >
            {open && (
              <SkillLibrary
                search={search}
                skills={skills}
                value={value}
                onSelect={(id) => {
                  if (id !== value) onChange(id)
                  onOpenChange(false)
                  if (skills.find((skill) => skill.id === id)?.styles?.length) setConfigureId(id)
                  else focusPrompt()
                }}
                onClose={() => onOpenChange(false)}
              />
            )}
          </Popover.Content>
        </Popover.Portal>
      </Popover.Root>
      {configuring && (
        <SkillStylePicker
          key={configuring.id}
          skill={configuring}
          value={styleId}
          onChange={onStyleChange}
          disabled={disabled}
          onClose={() => {
            setConfigureId(null)
            focusPrompt()
          }}
        />
      )}
    </>
  )
}

function SkillLibrary({
  search,
  skills,
  value,
  onSelect,
  onClose,
}: {
  skills: CreativeSkill[]
  value: string
  onSelect: (id: string) => void
  onClose: () => void
  search: RefObject<HTMLInputElement | null>
}) {
  const [category, setCategory] = useState('all')
  const [query, setQuery] = useState('')
  const panel = useRef<HTMLDivElement>(null)
  const filtered = skills
    .filter(
      (skill) =>
        category === 'all' ||
        (category === 'featured' ? skill.featured : skill.category === category),
    )
    .sort((a, b) => Number(!!b.featured) - Number(!!a.featured))
  return (
    <div ref={panel}>
      <Combobox
        value={value || undefined}
        onValueChange={onSelect}
        open
        onOpenChange={(next) => {
          if (!next) onClose()
        }}
        query={query}
        onQueryChange={setQuery}
      >
        <header className="mb-3 flex items-center justify-between gap-3 px-1">
          <div className="flex items-center gap-1.5 text-muted-foreground">
            <span>Skill</span>
            <Tooltip content="浏览技能可预览效果，选择后添加到输入框。">
              <IconButton aria-label="技能使用说明" className="size-8">
                <Info />
              </IconButton>
            </Tooltip>
          </div>
          <ComboboxInput
            ref={search}
            aria-label="搜索 Skill"
            placeholder="搜索 Skill"
            className="h-8"
            wrapperClassName="max-w-48 rounded-lg border border-line bg-surface px-2.5"
          />
        </header>
        <Tabs value={category} onValueChange={setCategory} variant="segment">
          <TabsList
            aria-label="技能分类"
            className="mb-2 max-w-full justify-start gap-0.5 overflow-x-auto rounded-none bg-transparent p-0"
          >
            {filters.map(([id, label]) => (
              <TabsTrigger
                key={id}
                value={id}
                indicatorClassName="bg-nav-active"
                className="min-h-8 rounded-[var(--radius-control)] px-3 text-sm whitespace-nowrap text-muted-foreground [&_[data-tabs-label]]:text-foreground"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
          <TabsContent value={category} className="mt-2">
            <SkillResults skills={filtered} anchor={panel} />
          </TabsContent>
        </Tabs>
        <footer className="mt-2 flex gap-2 border-t border-line pt-2">
          <Button
            variant="outline"
            size="sm"
            className="min-h-9 flex-1 rounded-[var(--radius-control)] border-border"
            onClick={() => {
              setCategory('all')
              setQuery('')
              search.current?.focus({ preventScroll: true })
            }}
          >
            <Search className="size-3.5" />
            探索更多
          </Button>
          <SkillUseButton skills={filtered} onSelect={onSelect} />
        </footer>
        {value && (
          <Button
            variant="ghost"
            size="sm"
            className="mt-1 w-full text-sm text-muted-foreground"
            onClick={() => onSelect('')}
          >
            不使用技能
          </Button>
        )}
      </Combobox>
    </div>
  )
}

function SkillResults({
  skills,
  anchor,
}: {
  skills: CreativeSkill[]
  anchor: RefObject<HTMLDivElement | null>
}) {
  const context = useComboboxContext('SkillResults')
  const [hovered, setHovered] = useState<string | null>(null)
  const preview = skills.find((skill) => skill.id === hovered && context.isVisible(skill.id))
  return (
    <>
      <ComboboxList ariaLabel="技能" className="h-[min(280px,calc(100dvh-300px))] max-h-none p-0">
        <ComboboxEmpty>没有匹配的技能</ComboboxEmpty>
        {skills.map((skill) => (
          <ComboboxItem
            key={skill.id}
            value={skill.id}
            textValue={skill.name}
            keywords={[skill.id, skill.description]}
            highlightClassName="rounded-[var(--radius-control)] bg-accent"
            onPointerMove={(event) => {
              if (event.pointerType !== 'touch') setHovered(skill.id)
            }}
            onPointerLeave={() => setHovered(null)}
            className="min-h-16 rounded-[var(--radius-control)] px-3 py-2.5 text-foreground [&>span:last-child]:hidden"
          >
            <span className="flex items-baseline gap-2 overflow-hidden">
              <span className="shrink-0 font-medium">{skill.name}</span>
              <span className="truncate text-muted-foreground">/{skill.id}</span>
            </span>
            <span className="mt-1 block truncate text-sm leading-5 text-muted-foreground">
              {skill.description}
            </span>
          </ComboboxItem>
        ))}
      </ComboboxList>
      <Tooltip
        open={!!preview}
        anchorRef={anchor}
        content={preview ? <SkillPreview skill={preview} /> : null}
        side="left"
        align="start"
        sideOffset={22}
        className="hidden w-80 max-w-80 overflow-hidden rounded-[var(--radius-dialog)] border border-border bg-popover p-0 text-sm shadow-panel min-[850px]:block"
      />
      {preview && (
        <div
          className="mt-2 flex gap-3 rounded-xl bg-surface-raised p-2 min-[850px]:hidden"
          aria-label="技能预览"
        >
          <SkillCover
            url={preview.coverUrl}
            name={preview.name}
            className="w-24 shrink-0 self-start rounded-lg"
          />
          <div className="min-w-0">
            <p className="font-medium">{preview.name}</p>
            <p className="mt-1 max-h-20 overflow-y-auto text-sm leading-5 text-muted-foreground">
              {preview.description}
            </p>
          </div>
        </div>
      )}
    </>
  )
}

function SkillPreview({ skill }: { skill: CreativeSkill }) {
  return (
    <>
      <SkillCover url={skill.coverUrl} name={skill.name} />
      <div className="p-4">
        <p className="font-semibold">{skill.name}</p>
        <p className="mt-3 max-h-44 overflow-y-auto text-sm leading-6 text-muted-foreground">
          {skill.description}
        </p>
      </div>
    </>
  )
}

function SkillUseButton({
  skills,
  onSelect,
}: {
  skills: CreativeSkill[]
  onSelect: (id: string) => void
}) {
  const context = useComboboxContext('SkillUseButton')
  const active = skills.find((skill) => skill.id === context.activeValue)
  return (
    <Button
      size="sm"
      className="min-h-9 flex-1"
      disabled={!active}
      onClick={() => active && onSelect(active.id)}
    >
      <Plus className="size-3.5" />
      使用技能
    </Button>
  )
}
