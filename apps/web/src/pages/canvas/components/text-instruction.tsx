import { useEffect } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { Extension } from '@tiptap/core'
import Placeholder from '@tiptap/extension-placeholder'
import { Plugin } from '@tiptap/pm/state'
import type { Node } from '@tiptap/pm/model'
import { canvasMessages } from '@/i18n/messages/canvas'
import { useCanvasEditor } from './context'
import { useCanvasHistory } from '../hooks/use-canvas-data'
import { promptStarterKit } from '../editor/prompt-starter-kit'
import { plainTextDocument } from '../editor/nodes/text-document'

const labels = canvasMessages.textAssistant
const readText = (doc: Node) => doc.textBetween(0, doc.content.size, '\n', '\n')
const limit = 12000
const instructions = [
  promptStarterKit,
  Placeholder.configure({ placeholder: labels.placeholder }),
  Extension.create({
    name: 'instructionLimit',
    addProseMirrorPlugins() {
      return [
        new Plugin({
          filterTransaction: (tr) => !tr.docChanged || readText(tr.doc).length <= limit,
        }),
      ]
    },
  }),
]

export function TextInstruction({ id, value }: { id: string; value: string }) {
  const canvas = useCanvasEditor()
  const history = useCanvasHistory(canvas)
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    extensions: instructions,
    content: plainTextDocument(value),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': labels.instruction,
        'aria-multiline': 'true',
        class:
          'nodrag nowheel min-h-16 max-h-48 overflow-y-auto rounded-[var(--radius-control)] bg-field p-2 text-sm leading-6 text-foreground outline-none [&_p]:m-0',
      },
      handleKeyDown(_, event) {
        if (event.isComposing || (!event.ctrlKey && !event.metaKey)) return false
        if (event.key.toLowerCase() === 'z') {
          if (event.shiftKey) canvas.commands.redo()
          else canvas.commands.undo()
          return true
        }
        if (event.key.toLowerCase() === 'y') {
          canvas.commands.redo()
          return true
        }
        return false
      },
    },
    onFocus: history.begin,
    onBlur: history.end,
    onUpdate: ({ editor: current }) =>
      canvas.commands.setAuthoring(id, { instruction: readText(current.state.doc) }),
  })
  useEffect(() => {
    if (editor && !editor.isDestroyed && readText(editor.state.doc) !== value) {
      editor.commands.setContent(plainTextDocument(value), { emitUpdate: false })
    }
  }, [editor, value])
  return (
    <EditorContent
      editor={editor}
      className="mb-2 [&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-placeholder [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]"
    />
  )
}
