import { TextAssistant } from './text-assistant'
import { recognizeReferences } from '../editor/prompt-inference'
import { FormError } from '@openmera/ui/components/ui/form-error'
import { useCanvasNodeWritable, useCanvasEditor } from '@/pages/canvas/components/context'
import { InlineReferencePreview } from '@/components/prompt/inline-reference-preview'
import { usePromptReferenceAnchor } from '@/hooks/use-prompt-reference-anchor'
import { Extension, mergeAttributes, type Range } from '@tiptap/core'
import { Plugin, PluginKey } from '@tiptap/pm/state'
import { Decoration, DecorationSet } from '@tiptap/pm/view'
import { createPortal } from 'react-dom'
import type { ReactNode } from 'react'
import { EditorContent, useEditor } from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Mention from '@tiptap/extension-mention'
import Placeholder from '@tiptap/extension-placeholder'
import { exitSuggestion } from '@tiptap/suggestion'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import { useStore } from 'zustand'
import { useCanvasHistory, useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { ReferencePicker } from '@/components/prompt/reference-picker'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { getModel } from '@openmera/client/lib/models/parameters'
import { promptParts, promptReferences, referenceIssue } from '@/pages/canvas/editor/prompt'
import { fromPromptContent, toPromptContent } from '@/pages/canvas/editor/prompt-content'
import { cn } from '@openmera/ui/lib/utils'
import { PromptReferences } from './prompt-references'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { Plus } from 'lucide-react'
import { canvasMessages } from '@/i18n/messages/canvas'

export function PromptInput({
  node,
  placeholder,
  expanded = false,
  toolsOpen = false,
  prefix,
  referenceActions,
}: {
  node: CanvasNode
  placeholder: string
  expanded?: boolean
  toolsOpen?: boolean
  prefix?: ReactNode
  referenceActions?: ReactNode
}) {
  const store = useCanvasEditor()
  const flow = useReactFlow()
  const document = useStore(store.document)
  const writable = useCanvasNodeWritable(node.id)
  const { catalog } = useCanvasModels(store)
  const history = useCanvasHistory(store)
  const [picker, setPicker] = useState<Range | null>(null)
  const [addOpen, setAddOpen] = useState(false)
  const addButton = useRef<HTMLButtonElement>(null)
  const [query, setQuery] = useState('')
  const [error, setError] = useState('')
  const references = useMemo(() => promptReferences(document, node.id), [document, node.id])
  const model = getModel(node.data.generation?.modelId, catalog)
  const referenceUnavailable = node.data.repaint
    ? '局部重绘不支持资源引用'
    : !model
      ? node.data.generation?.modelId
        ? '当前模型不可用，请重新选择'
        : '请先选择模型'
      : !model.canGenerate
        ? '当前模型不可用，请重新选择'
        : (model.maxImages ?? 0) === 0 && (model.maxVideos ?? 0) === 0
          ? '当前模型不支持资源引用'
          : undefined
  const editor = useEditor({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    editable: writable,
    extensions: [
      StarterKit.configure({
        blockquote: false,
        bold: false,
        bulletList: false,
        code: false,
        codeBlock: false,
        dropcursor: false,
        gapcursor: false,
        heading: false,
        horizontalRule: false,
        italic: false,
        link: false,
        listItem: false,
        listKeymap: false,
        orderedList: false,
        strike: false,
        underline: false,
        undoRedo: false,
      }),
      Placeholder.configure({ placeholder }),
      Extension.create({
        name: 'canvasHistory',
        addKeyboardShortcuts: () => ({
          Tab: ({ editor: current }) => {
            if (!current.isEditable) return false
            const result = recognizeReferences(
              fromPromptContent(current.getJSON()),
              promptReferences(store.read(), node.id),
            )
            if (!result) return false
            store.commands.editPrompt(node.id, result)
            setPicker(null)
            return true
          },
          'Mod-z': () => {
            store.commands.undo()
            return true
          },
          'Mod-Shift-z': () => {
            store.commands.redo()
            return true
          },
          'Mod-y': () => {
            store.commands.redo()
            return true
          },
        }),
      }),
      Mention.configure({
        deleteTriggerWithBackspace: true,
        renderText: ({ node: mention }) =>
          promptReferences(store.read(), node.id).find((ref) => ref.node.id === mention.attrs.id)
            ?.placeholder ?? '',
        renderHTML: ({ node: mention, options }) => {
          const reference = promptReferences(store.read(), node.id).find(
            (ref) => ref.node.id === mention.attrs.id,
          )
          const result = reference?.node.data.result
          const attributes = mergeAttributes(options.HTMLAttributes, {
            'data-type': 'mention',
            tabindex: '0',
            role: 'button',
            'aria-label': reference?.label ?? '引用资源',
            'data-id': mention.attrs.id,
            'data-label': reference?.label ?? mention.attrs.label,
            class:
              'mx-0.5 inline-flex items-center gap-1 rounded-[var(--radius-control)] border border-line bg-surface-hover px-1 py-0.5 align-middle text-sm text-foreground',
          })
          const label = reference?.label ?? String(mention.attrs.label ?? '资源')
          return result && reference?.node.type === 'image'
            ? [
                'span',
                attributes,
                [
                  'img',
                  {
                    src: result.url,
                    alt: '',
                    class: 'size-5 rounded object-cover',
                    draggable: 'false',
                  },
                ],
                ['span', {}, label],
              ]
            : ['span', attributes, label]
        },
        suggestion: {
          char: '@',
          allowedPrefixes: null,
          // Opening the picker must also explain unavailable references. Capability
          // checks still apply to candidates and the insert command.
          allow: ({ editor }) => editor.isEditable && store.read().writable,
          items: () => [],
          render: () => ({
            onStart: ({ range, query: value }) => {
              setQuery(value)
              setPicker(range)
            },
            onUpdate: ({ range, query: value }) => {
              setQuery(value)
              setPicker(range)
            },
          }),
        },
      }),
    ],
    content: toPromptContent(promptParts(node, references), references),
    editorProps: {
      attributes: {
        role: 'textbox',
        'aria-label': '提示词',
        'aria-multiline': 'true',
        class:
          'nodrag nowheel w-full border-0 bg-transparent px-2 pt-1 pb-10 text-sm leading-[1.65] text-foreground outline-none focus:shadow-none focus:outline-none focus-visible:outline-none [&_p]:m-0',
      },
    },
    onFocus: history.begin,
    onBlur: history.end,
    onUpdate: ({ editor: current }) => {
      try {
        store.commands.editPrompt(node.id, fromPromptContent(current.getJSON()))
        setError('')
      } catch (cause) {
        setError(cause instanceof Error ? cause.message : '引用失败')
        const latest = store.read().nodes.find((item) => item.id === node.id)
        if (latest)
          current.commands.setContent(
            toPromptContent(
              promptParts(latest, promptReferences(store.read(), node.id)),
              promptReferences(store.read(), node.id),
            ),
            { emitUpdate: false },
          )
      }
    },
  })
  // Inline and expanded editors share node data without resetting the cursor on each keystroke.
  useEffect(() => {
    if (!editor) return
    const content = toPromptContent(promptParts(node, references), references)
    const current = editor.getJSON()
    const labels = new Map(references.map((ref) => [ref.node.id, ref.label]))
    const staleLabel = current.content?.some((paragraph) =>
      paragraph.content?.some(
        (part) =>
          part.type === 'mention' &&
          'attrs' in part &&
          part.attrs?.label !== labels.get(part.attrs?.id),
      ),
    )
    if (
      staleLabel ||
      JSON.stringify(promptParts(node, references)) !== JSON.stringify(fromPromptContent(current))
    ) {
      const selection = editor.state.selection
      editor.commands.setContent(content, { emitUpdate: false })
      const end = editor.state.doc.content.size - 1
      editor.commands.setTextSelection({
        from: Math.min(selection.from, end),
        to: Math.min(selection.to, end),
      })
    }
  }, [editor, node, references])
  useEffect(() => {
    editor?.setEditable(writable, false)
    if (!writable) {
      setPicker(null)
      setAddOpen(false)
    }
  }, [editor, writable])

  const hasPrefix = !!prefix
  const [prefixHost, setPrefixHost] = useState<HTMLElement | null>(null)
  useEffect(() => {
    if (!editor || !hasPrefix || editor.isDestroyed) return
    const host = window.document.createElement('span')
    host.contentEditable = 'false'
    const key = new PluginKey('imageRecipeChip')
    editor.registerPlugin(
      new Plugin({
        key,
        props: {
          decorations: (state) =>
            DecorationSet.create(state.doc, [
              Decoration.widget(1, () => host, {
                key: 'recipe',
                side: -1,
                stopEvent: () => true,
                ignoreSelection: true,
              }),
            ]),
        },
      }),
    )
    setPrefixHost(host)
    return () => {
      if (!editor.isDestroyed) editor.unregisterPlugin(key)
      setPrefixHost(null)
    }
  }, [editor, hasPrefix])

  const referenceAnchor = usePromptReferenceAnchor(editor, picker)
  const pickerAnchor = useCallback(
    () => (addOpen ? (addButton.current?.getBoundingClientRect() ?? null) : referenceAnchor()),
    [addOpen, referenceAnchor],
  )
  const insert = (id: string) => {
    if (!editor || !writable) return
    if (referenceUnavailable) {
      setError(referenceUnavailable)
      return
    }
    const source = store.read().nodes.find((item) => item.id === id)
    const issue = source ? referenceIssue(store.read(), node.id, source, model) : '引用节点已删除'
    if (issue) {
      setError(issue)
      return
    }
    const range = picker ?? editor.state.selection
    editor
      .chain()
      .focus()
      .insertContentAt(range, [
        { type: 'mention', attrs: { id } },
        { type: 'text', text: ' ' },
      ])
      .run()
    setPicker(null)
    setAddOpen(false)
    exitSuggestion(editor.view)
  }
  const remove = (id: string) => {
    const current = store.read()
    store.commands.removeEdges(
      current.edges
        .filter((edge) => edge.source === id && edge.target === node.id && !edge.derived)
        .map((edge) => edge.id),
    )
  }
  const focus = (id: string) => {
    store.commands.select(id)
    void flow.fitView({
      nodes: [{ id }],
      maxZoom: 1,
      padding: 0.4,
      duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200,
    })
  }
  const candidates = document.nodes.filter(
    (source) =>
      !referenceUnavailable &&
      source.id !== node.id &&
      source.data.result &&
      ((source.type === 'image' && (model?.maxImages ?? 0) > 0) ||
        (source.type === 'video' && model?.kind === 'video' && (model.maxVideos ?? 0) > 0)),
  )
  const referencedIds = new Set(references.map((reference) => reference.node.id))
  const referenceRow = (
    <PromptReferences
      references={references}
      disabled={!writable}
      insert={insert}
      remove={remove}
      focus={focus}
      reorder={(ids) => store.commands.reorderReferences(node.id, ids)}
      addAction={
        referenceActions && (
          <Button
            ref={addButton}
            variant="ghost"
            type="button"
            aria-label={canvasMessages.addPromptReference}
            aria-expanded={addOpen}
            aria-haspopup="dialog"
            disabled={!writable || !editor}
            className="size-14 shrink-0 rounded-control border border-line bg-contrast/5 p-0 text-soft hover:bg-surface-hover"
            onClick={() => {
              if (!editor) return
              exitSuggestion(editor.view)
              setPicker(null)
              setQuery('')
              setAddOpen(!addOpen)
            }}
          >
            <Plus className="size-3.5" aria-hidden />
          </Button>
        )
      }
    />
  )
  return (
    <>
      <div className="flex flex-wrap items-center gap-1">
        {node.type === 'audio' &&
          node.data.audio?.mode === 'tts' &&
          model?.fields.some((f) => f.key === 'pitch') &&
          writable && (
            <select
              aria-label="插入停顿或语气词"
              className="h-8 rounded-control bg-field px-2"
              value=""
              onChange={(e) =>
                editor?.chain().focus().insertContent({ type: 'text', text: e.target.value }).run()
              }
            >
              <option disabled value="">
                插入停顿或语气词
              </option>
              {[
                ['<#0.25#>', '停顿 0.25 秒'],
                ['<#0.5#>', '停顿 0.5 秒'],
                ['<#1#>', '停顿 1 秒'],
                ['<#2#>', '停顿 2 秒'],
                ['(laughs)', '笑声'],
                ['(chuckle)', '轻笑'],
                ['(sighs)', '叹气'],
                ['(breath)', '呼吸'],
                ['(gasps)', '惊叹'],
                ['(coughs)', '咳嗽'],
              ].map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          )}
        <TextAssistant node={node} />
        {writable && references.length > 0 && (
          <Button
            variant="ghost"
            className="h-8 px-2 text-sm"
            title="用 Tab 识别已连接的编号、名称或文件名"
            onClick={() => {
              if (!editor) return
              const parts = recognizeReferences(fromPromptContent(editor.getJSON()), references)
              if (!parts) {
                setError('未找到可识别的编号或唯一名称')
                return
              }
              store.commands.editPrompt(node.id, parts)
              setError('')
            }}
          >
            识别引用 · Tab
          </Button>
        )}
      </div>
      <InlineReferencePreview
        editor={editor}
        items={references.map((ref) => ({
          id: ref.node.id,
          nodeId: ref.node.id,
          label: ref.node.name,
          url: ref.node.type === 'image' ? ref.node.data.result?.url : undefined,
        }))}
        focus={focus}
      />
      {referenceActions ? (
        <div className="flex min-w-0 items-start justify-between">
          {referenceRow}
          <div className="flex shrink-0 items-center gap-1 pr-1">{referenceActions}</div>
        </div>
      ) : (
        referenceRow
      )}
      {prefix && prefixHost && createPortal(prefix, prefixHost)}
      <EditorContent
        editor={editor}
        className={cn(
          'overflow-y-auto [&_.tiptap]:min-h-full',
          expanded ? 'h-[min(50dvh,430px)]' : 'h-32',
          node.type === 'video' &&
            !expanded &&
            'motion-safe:transition-[height] motion-safe:duration-[220ms] motion-safe:ease-out',
          toolsOpen && !expanded && 'h-[clamp(3rem,50dvh-17.5rem,8rem)]',
          toolsOpen && expanded && 'max-h-[max(3rem,100dvh-19rem)]',
          !hasPrefix &&
            '[&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-placeholder [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]',
        )}
      />
      <ReferencePicker
        open={(!!picker || addOpen) && writable}
        anchor={pickerAnchor}
        layout={addOpen ? 'composer' : 'caret'}
        label={addOpen ? canvasMessages.addPromptReference : undefined}
        className={addOpen ? 'w-56 border border-border shadow-panel' : undefined}
        query={query}
        onQueryChange={setQuery}
        onClose={(restore) => {
          setPicker(null)
          setAddOpen(false)
          if (editor) {
            exitSuggestion(editor.view)
            if (restore) {
              if (addOpen) addButton.current?.focus()
              else editor.commands.focus()
            }
          }
        }}
        onSelect={insert}
        items={candidates.map((source) => ({
          id: source.id,
          label: source.name,
          kind: source.type as 'image' | 'video',
          thumbnail: source.type === 'image' ? source.data.result?.url : undefined,
          referenced: referencedIds.has(source.id),
          keywords: references.find((ref) => ref.node.id === source.id)?.label,
          issue: referenceIssue(document, node.id, source, model),
        }))}
        kinds={
          referenceUnavailable
            ? []
            : (['image', 'video'] as const).filter(
                (kind) =>
                  (kind === 'image'
                    ? model?.maxImages
                    : model?.kind === 'video'
                      ? model.maxVideos
                      : 0) ?? 0,
              )
        }
        empty={referenceUnavailable ?? '没有可引用的资源'}
        limit={
          referenceUnavailable
            ? undefined
            : (['image', 'video'] as const)
                .flatMap((kind) => {
                  const max = (kind === 'image' ? model?.maxImages : model?.maxVideos) ?? 0
                  const count = new Set(
                    references
                      .filter((ref) => ref.node.type === kind)
                      .map((ref) => ref.node.data.result?.id ?? ref.node.id),
                  ).size
                  return max > 0 ? [`${kind === 'image' ? '图片' : '视频'} ${count}/${max}`] : []
                })
                .join(' · ')
        }
      />
      {error && <FormError>{error}</FormError>}
    </>
  )
}
