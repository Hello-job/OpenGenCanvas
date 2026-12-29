import { agentMessages } from '@/i18n/messages/agent'
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Editor } from '@tiptap/core'
import { agentContent, agentImages, readAgentContent } from '@/pages/agent/utils/composer'
import type { AgentFile, AgentPromptPart, CreativeSkill } from '@opengencanvas/client/types/agent'

type PromptValue = { parts: string; skill: string; order: string }
type PromptSyncOptions = {
  parts: AgentPromptPart[]
  skill?: CreativeSkill
  files: AgentFile[]
  imageOrder?: string[]
  imageNames: ReadonlyMap<string, string>
  disabled: boolean
  onPartsChange: (parts: AgentPromptPart[]) => void
  onImageOrderChange: (ids: string[]) => void
  onSkillChange: (id: string) => void
  onEdit: () => void
}

function promptValue(parts: AgentPromptPart[], skill: string, order?: string[]): PromptValue {
  return {
    parts: JSON.stringify(parts),
    skill,
    order: JSON.stringify(agentImages(parts, order).map((image) => image.assetId)),
  }
}

// The editor owns in-progress input. Props are acknowledgements or explicit external edits,
// never a second document to reapply whenever React renders.
export function useAgentPromptSync(editor: Editor | null, options: PromptSyncOptions) {
  const latest = useRef(options)
  const initial = promptValue(options.parts, options.skill?.id ?? '', options.imageOrder)
  const state = useRef({ received: initial, published: initial })
  const synchronize = useRef<(() => void) | null>(null)

  useLayoutEffect(() => {
    latest.current = options
    synchronize.current?.()
  })

  useEffect(() => {
    if (!editor) return
    let timer: ReturnType<typeof setTimeout> | undefined
    let pendingPublish = false
    const sync = () => {
      if (editor.view.composing) return
      const next = latest.current
      const incoming = promptValue(next.parts, next.skill?.id ?? '', next.imageOrder)
      const { received, published } = state.current
      state.current.received = incoming
      const partsChanged = incoming.parts !== received.parts && incoming.parts !== published.parts
      const skillChanged = incoming.skill !== received.skill && incoming.skill !== published.skill
      const orderChanged = incoming.order !== received.order && incoming.order !== published.order

      if (partsChanged) {
        const { from, to } = editor.state.selection
        editor.commands.setContent(
          agentContent(next.parts, next.skill, next.files, next.imageOrder, next.imageNames),
          { emitUpdate: false },
        )
        const end = editor.state.doc.content.size - 1
        // A restored draft can include a new skill before the old caret position.
        editor.commands.setTextSelection(
          skillChanged && next.skill ? end : { from: Math.min(from, end), to: Math.min(to, end) },
        )
        state.current.published = incoming
      }

      const tr = editor.state.tr.setMeta('preventUpdate', true)
      if (skillChanged && !partsChanged) {
        const positions: number[] = []
        tr.doc.descendants((node, at) => {
          if (node.type.name === 'agentSkill') positions.push(at)
        })
        for (const at of positions.reverse()) tr.delete(at, at + 1)
        if (next.skill)
          tr.insert(
            1,
            editor.schema.nodes.agentSkill.create({
              id: next.skill.id,
              revision: next.skill.revision,
              label: next.skill.name,
            }),
          )
        state.current.published = { ...state.current.published, skill: incoming.skill }
      } else tr.setMeta('addToHistory', false)

      const parts = readAgentContent(tr.doc.toJSON()).parts
      if (orderChanged) {
        const order = agentImages(parts, next.imageOrder).map((image) => image.assetId)
        tr.setDocAttribute('imageOrder', order)
        state.current.published = { ...state.current.published, order: JSON.stringify(order) }
      }
      const labels = new Map(
        agentImages(parts, tr.doc.attrs.imageOrder).map((image, index) => [
          image.assetId,
          next.imageNames.get(image.assetId) || agentMessages.attachments.unnamedImage(index + 1),
        ]),
      )
      tr.doc.descendants((node, at) => {
        const skill = node.type.name === 'agentSkill' && node.attrs.id === next.skill?.id
        const label = skill
          ? next.skill?.name
          : node.type.name === 'agentImage'
            ? labels.get(node.attrs.id)
            : node.type.name === 'agentFile'
              ? (next.files.find((file) => file.id === node.attrs.id)?.name ??
                agentMessages.attachments.unnamedFile)
              : undefined
        if (
          label &&
          (node.attrs.label !== label || (skill && node.attrs.revision !== next.skill?.revision))
        )
          tr.setNodeMarkup(at, undefined, {
            ...node.attrs,
            label,
            ...(skill ? { revision: next.skill?.revision } : {}),
          })
      })
      if (tr.docChanged) editor.view.dispatch(tr)
      else if (incoming.skill && incoming.skill !== received.skill && !parts.length) {
        // Undo can restore the token before React supplies the skill's placeholder.
        editor.view.updateState(editor.state)
      }
    }
    const publish = () => {
      const next = latest.current
      if (editor.view.composing) return
      if (next.disabled) {
        pendingPublish = true
        return
      }
      pendingPublish = false
      const content = readAgentContent(editor.getJSON())
      const order = agentImages(content.parts, editor.state.doc.attrs.imageOrder).map(
        (image) => image.assetId,
      )
      const value = promptValue(content.parts, content.skillIds[0] ?? '', order)
      const previous = state.current.published
      state.current.published = value
      if (value.parts !== previous.parts) next.onPartsChange(content.parts)
      if (value.order !== previous.order) next.onImageOrderChange(order)
      if (value.skill !== previous.skill) next.onSkillChange(value.skill)
      next.onEdit()
    }
    const commit = () => {
      clearTimeout(timer)
      // ProseMirror flushes the final DOM mutations after compositionend's handlers.
      timer = setTimeout(() => {
        sync()
        publish()
      }, 0)
    }
    synchronize.current = () => {
      sync()
      if (pendingPublish && !latest.current.disabled) publish()
    }
    editor.on('update', publish)
    editor.view.dom.addEventListener('compositionend', commit)
    sync()
    return () => {
      clearTimeout(timer)
      synchronize.current = null
      editor.off('update', publish)
      editor.view.dom.removeEventListener('compositionend', commit)
    }
  }, [editor])
}
