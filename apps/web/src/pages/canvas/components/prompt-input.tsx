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
import { promptStarterKit } from '../editor/prompt-starter-kit'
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
import { MousePointerSquareDashed } from 'lucide-react'
import { CanvasReferenceTargets } from './nodes/video/references/canvas-targets'
import { VideoReferenceTools } from './nodes/video/references/tools'
import { VideoPromptActions } from './nodes/video/prompt-actions'
import { Tooltip } from '@openmera/ui/components/ui/beui/tooltip'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@openmera/ui/components/ui/beui/select'
import { canvasMessages } from '@/i18n/messages/canvas'

export function PromptInput({
  node,
  placeholder,
  expanded = false,
  toolsOpen = false,
  prefix,
  referenceActions,
  tools,
  beforeReferences,
}: {
  node: CanvasNode
  placeholder: string
  expanded?: boolean
  toolsOpen?: boolean
  prefix?: ReactNode
  referenceActions?: ReactNode
  tools?: ReactNode
  beforeReferences?: ReactNode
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
      promptStarterKit,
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
          'nodrag nowheel w-full border-0 bg-transparent px-0 pt-0.5 pb-4 text-sm leading-[1.65] text-foreground outline-none focus:shadow-none focus:outline-none focus-visible:outline-none [&_p]:m-0',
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
  const insert = (id: string, annotation = '') => {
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
        { type: 'text', text: annotation ? ' ' + annotation + ' ' : ' ' },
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
  const candidates =
    !picker && !addOpen
      ? []
      : document.nodes.filter(
          (source) =>
            !referenceUnavailable &&
            source.id !== node.id &&
            source.data.result &&
            ((source.type === 'image' && (model?.maxImages ?? 0) > 0) ||
              (source.type === 'video' && model?.kind === 'video' && (model.maxVideos ?? 0) > 0)),
        )
  const referencedIds = new Set(references.map((reference) => reference.node.id))
  const choices = candidates.map((source) => ({
    id: source.id,
    label: source.name,
    kind: source.type as 'image' | 'video',
    thumbnail: source.type === 'image' ? source.data.result?.url : undefined,
    referenced: referencedIds.has(source.id),
    keywords: references.find((ref) => ref.node.id === source.id)?.label,
    issue: referenceIssue(document, node.id, source, model),
  }))
  const toggleReference = (id: string) => {
    const choice = choices.find((item) => item.id === id)
    if (!choice || choice.issue || !store.canEditNode(node.id)) return
    if (choice.referenced) remove(id)
    else store.commands.connect(id, node.id)
    setError('')
  }
  const t = canvasMessages.promptControls
  const hasReferences = references.length > 0
  const video = node.type === 'video'
  const insertText = (value: string) => {
    if (editor && writable)
      editor.chain().focus().insertContent({ type: 'text', text: value }).run()
  }
  const identify = () => {
    if (!editor || !writable) return
    const parts = recognizeReferences(fromPromptContent(editor.getJSON()), references)
    if (!parts) {
      setError(canvasMessages.videoPrompt.noMatch)
      return
    }
    store.commands.editPrompt(node.id, parts)
    setError('')
  }
  const addAction = video && (
    <Tooltip content={hasReferences ? canvasMessages.addPromptReference : null}>
      <Button
        ref={addButton}
        variant="ghost"
        size="sm"
        aria-label={canvasMessages.addPromptReference}
        aria-expanded={addOpen}
        aria-haspopup="dialog"
        disabled={!writable || !editor}
        className="h-6 shrink-0 gap-1 rounded-lg bg-contrast/5 px-2 text-xs font-normal text-soft hover:bg-surface-hover aria-expanded:bg-accent"
        onClick={() => {
          if (!editor) return
          exitSuggestion(editor.view)
          setPicker(null)
          setQuery('')
          setAddOpen(!addOpen)
        }}
      >
        <MousePointerSquareDashed className="size-3.5" aria-hidden />
        {canvasMessages.videoPrompt.canvasReference}
      </Button>
    </Tooltip>
  )
  return (
    <>
      <div className="flex min-w-0 items-start justify-between gap-1 has-[>div:only-child:empty]:hidden">
        <div
          className={cn(
            'flex min-w-0 flex-1 flex-wrap items-center gap-1.5 empty:hidden',
            video && 'gap-1',
          )}
        >
          {tools}
          {video && (
            <>
              <VideoReferenceTools
                node={node}
                canvasAction={addAction}
                disabled={!writable || !editor}
                insertMark={insert}
              />
              <VideoPromptActions
                node={node}
                insertText={insertText}
                disabled={!writable || !editor}
                canIdentify={hasReferences}
                identify={identify}
              />
            </>
          )}
          {node.type === 'audio' &&
            node.data.audio?.mode === 'tts' &&
            model?.fields.some((f) => f.key === 'pitch') &&
            writable && (
              <Select
                value=""
                disabled={!editor}
                onValueChange={(value) =>
                  editor?.chain().focus().insertContent({ type: 'text', text: value }).run()
                }
              >
                <SelectTrigger
                  aria-label={t.pause}
                  className="h-8 border-line bg-transparent text-soft hover:bg-accent"
                >
                  {t.pause}
                </SelectTrigger>
                <SelectContent className="w-44">
                  {t.pauses.map(([value, label]) => (
                    <SelectItem key={value} label={label} value={value}>
                      {label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          {!video && <TextAssistant node={node} />}
          {!video && writable && hasReferences && (
            <Tooltip content={t.identifyHint}>
              <Button
                variant="ghost"
                size="sm"
                className="h-7 gap-1.5 px-1.5 text-xs"
                onClick={identify}
              >
                {t.identify}
                <kbd className="rounded border border-line px-1 font-sans text-[10px] leading-4">
                  Tab
                </kbd>
              </Button>
            </Tooltip>
          )}
        </div>
        {referenceActions && (
          <div className="ml-auto flex shrink-0 items-center gap-1">{referenceActions}</div>
        )}
      </div>
      {beforeReferences}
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
      <PromptReferences
        references={references}
        disabled={!writable}
        insert={insert}
        remove={remove}
        focus={focus}
        reorder={(ids) => store.commands.reorderReferences(node.id, ids)}
        frames={node.data.authoring?.videoMode === 'frames'}
      />
      {prefix && prefixHost && createPortal(prefix, prefixHost)}
      <EditorContent
        editor={editor}
        className={cn(
          'min-w-0 overflow-y-auto overscroll-contain [&_.tiptap]:min-h-full',
          expanded ? 'h-[min(50dvh,430px)]' : 'h-24',
          node.type === 'video' &&
            !expanded &&
            'motion-safe:transition-[height] motion-safe:duration-[220ms] motion-safe:ease-out',
          toolsOpen &&
            !expanded &&
            (video ? 'h-[clamp(3rem,50dvh-17.5rem,4.5rem)]' : 'h-[clamp(3rem,50dvh-17.5rem,8rem)]'),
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
        className={
          addOpen
            ? 'w-64 rounded-[var(--radius-menu)] border border-border shadow-panel'
            : undefined
        }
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
        onSelect={addOpen ? toggleReference : insert}
        items={choices}
        selectionFooter={
          addOpen && (
            <CanvasReferenceTargets
              items={choices}
              expanded={expanded}
              toggle={toggleReference}
              close={() => {
                setAddOpen(false)
                addButton.current?.focus()
              }}
            />
          )
        }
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
                  const mode = node.data.authoring?.videoMode
                  const max =
                    mode === 'frames'
                      ? kind === 'image'
                        ? 2
                        : 0
                      : mode === 'edit' && kind === 'video'
                        ? 1
                        : ((kind === 'image' ? model?.maxImages : model?.maxVideos) ?? 0)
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
