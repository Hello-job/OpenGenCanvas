import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import type { CreativeSkill } from '@opengencanvas/client/types/agent'
import type { Node } from '@tiptap/pm/model'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { agentMessages } from '@/i18n/messages/agent'

const messages = agentMessages.composer

// Keep the hint after the caret and outside the editable document, including clipboard and undo.
export function skillPlaceholder(doc: Node, skill?: CreativeSkill) {
  const paragraph = doc.firstChild
  const token = paragraph?.firstChild
  if (
    !skill?.placeholder ||
    doc.childCount !== 1 ||
    paragraph?.childCount !== 1 ||
    token?.type.name !== 'agentSkill' ||
    token.attrs.id !== skill.id
  )
    return null
  return DecorationSet.create(doc, [
    Decoration.widget(
      doc.content.size - 1,
      () => {
        const hint = document.createElement('span')
        hint.dataset.skillPlaceholder = skill.placeholder
        hint.className =
          'pointer-events-none text-placeholder select-none before:content-[attr(data-skill-placeholder)]'
        return hint
      },
      { key: skill.placeholder, side: 1 },
    ),
  ])
}

export function AgentPromptHints({
  placeholder,
  onMention,
  onOpenSkills,
}: {
  placeholder: string
  onMention: () => void
  onOpenSkills?: () => void
}) {
  return (
    <div className="pointer-events-none absolute inset-x-1 top-1 hidden text-sm leading-6 text-placeholder select-none group-has-[.is-editor-empty]/prompt:block">
      {placeholder}
      <Shortcut label={messages.mention} onClick={onMention} symbol="@" />
      {onOpenSkills && (
        <>
          {' · '}
          <Shortcut label={messages.useSkill} onClick={onOpenSkills} symbol="/" />
        </>
      )}
    </div>
  )
}

function Shortcut({
  label,
  onClick,
  symbol,
}: {
  label: string
  onClick: () => void
  symbol: string
}) {
  return (
    <Button
      variant="ghost"
      size="sm"
      aria-label={label}
      onClick={onClick}
      className="group/key pointer-events-auto inline-flex h-6 gap-1 px-0 align-baseline whitespace-nowrap text-placeholder hover:bg-transparent"
    >
      <kbd className="grid size-[22px] place-items-center rounded-[var(--radius-control)] border border-line bg-surface font-sans font-medium text-muted-foreground group-hover/key:text-foreground">
        {symbol}
      </kbd>
      {label}
    </Button>
  )
}
