import { NodeViewWrapper, type NodeViewProps } from '@tiptap/react'
import { X } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { removeAgentReference } from '@/pages/agent/components/composer/reference-transactions'

export function AgentSkillToken({ node, editor }: NodeViewProps) {
  return (
    <NodeViewWrapper
      as="span"
      contentEditable={false}
      data-agent-skill={node.attrs.id}
      className="relative mr-1 inline-flex h-6 max-w-full items-center rounded-[var(--radius-control)] border border-line bg-surface-hover pr-8 pl-1.5 align-middle text-sm text-foreground"
    >
      <span className="truncate">{String(node.attrs.label ?? '技能')}</span>
      <IconButton
        aria-label={`移除${String(node.attrs.label ?? '技能')}`}
        disabled={!editor.isEditable}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          if (!editor.isEditable) return
          editor.view.dispatch(removeAgentReference(editor.state.tr, 'agentSkill', node.attrs.id))
          editor.commands.focus()
        }}
        className="absolute top-1/2 right-0 size-8 -translate-y-1/2 hover:bg-transparent"
      >
        <X />
      </IconButton>
    </NodeViewWrapper>
  )
}
