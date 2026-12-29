import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useContext, useEffect, useMemo, useState, type RefObject } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import { Node as ProseMirrorNode, Slice } from '@tiptap/pm/model'
import { ArrowLeft } from 'lucide-react'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { cn } from '@opengencanvas/ui/lib/utils'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { useCanvasHistory } from '@/pages/canvas/hooks/use-canvas-data'
import {
  plainTextDocument,
  readMarkdownText,
  textEditorData,
  textExtensions,
  type TextBlock,
} from '@/pages/canvas/editor/nodes/text-document'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { textContentClass } from './appearance'
import { TextFormattingToolbar } from './formatting-toolbar'

export function TextEditor({
  node,
  formatted,
  writable,
  onClose,
  returnFocus,
}: {
  node: CanvasNode
  formatted?: TextBlock
  writable: boolean
  onClose: () => void
  returnFocus: RefObject<HTMLDivElement | null>
}) {
  const canvas = useCanvasEditor()
  const history = useCanvasHistory(canvas)
  const persistence = useContext(PersistenceContext)
  const [error, setError] = useState('')
  const [copyError, setCopyError] = useState('')
  const { text } = node.data
  const content = useMemo(() => formatted ?? plainTextDocument(text), [formatted, text])
  const editor = useEditor({
    extensions: textExtensions,
    content,
    editable: writable,
    immediatelyRender: false,
    autofocus: 'end',
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': '文本正文',
        'aria-multiline': 'true',
        tabindex: '0',
      },
      handlePaste(view, event) {
        const clipboard = event.clipboardData
        if (!clipboard || !view.editable) return false
        const markdown = clipboard.getData('text/markdown')
        const source =
          markdown || (!clipboard.getData('text/html') && clipboard.getData('text/plain'))
        const content = source && readMarkdownText(source)
        if (!content) return false
        const document = ProseMirrorNode.fromJSON(view.state.schema, content)
        const transaction = view.state.tr
          .replaceSelection(new Slice(document.content, 0, 0))
          .setMeta('paste', true)
          .setMeta('uiEvent', 'paste')
          .scrollIntoView()
        view.dispatch(transaction)
        return true
      },
    },
    onUpdate: ({ editor }) => {
      try {
        if (!canvas.canEditNode(node.id)) throw new Error('当前节点为只读')
        const data = textEditorData(editor.state.doc)
        history.begin()
        canvas.commands.editText(node.id, data)
        setError('')
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : '无法保存文本')
      }
    },
  })
  useEffect(() => {
    if (!editor) return
    editor.setEditable(writable, false)
    editor.view.dom.setAttribute('aria-readonly', String(!writable))
  }, [editor, writable])
  useEffect(() => {
    if (!editor) return
    const next = ProseMirrorNode.fromJSON(editor.schema, content)
    if (!editor.state.doc.eq(next)) editor.commands.setContent(next, { emitUpdate: false })
  }, [editor, content])
  const close = () => {
    if (error && writable) return
    history.end()
    onClose()
  }
  const status = persistence?.status
  const saveError = status?.mode === 'error' || status?.mode === 'conflict' ? status.message : ''
  return (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed inset-0 z-[1100] flex flex-col bg-canvas text-foreground"
          onCloseAutoFocus={(event) => {
            event.preventDefault()
            returnFocus.current?.focus({ preventScroll: true })
          }}
          onEscapeKeyDown={(event) => {
            if (editor?.view.composing || (error && writable)) event.preventDefault()
          }}
        >
          <Dialog.Title className="sr-only">文本编辑器</Dialog.Title>
          <div className="absolute top-4 right-5 left-5 z-10 flex items-center justify-between gap-3">
            <IconButton
              aria-label="返回画布"
              className="size-10 rounded-full border border-border bg-surface"
              onClick={close}
            >
              <ArrowLeft />
            </IconButton>
            {(error || copyError || saveError) && (
              <FormError>{error || copyError || saveError}</FormError>
            )}
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
            <EditorContent
              editor={editor}
              className={cn(
                'mx-auto min-h-full w-full max-w-4xl px-6 pt-[clamp(5.5rem,13dvh,9rem)] pb-10 sm:px-10 [&_.tiptap]:min-h-[50dvh] [&_.tiptap]:outline-none',
                textContentClass,
              )}
            />
          </div>
          {editor && (
            <TextFormattingToolbar
              editor={editor}
              writable={writable}
              onCopy={async () => {
                try {
                  await navigator.clipboard.writeText(editor.getText({ blockSeparator: '\n' }))
                  setCopyError('')
                } catch {
                  setCopyError('复制文本失败')
                }
              }}
            />
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
}
