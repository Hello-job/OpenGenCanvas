import { agentMessages } from '@/i18n/messages/agent'
import { documentLimitError } from '../../utils/document-limits'
import { FieldError } from '@opengencanvas/ui/components/ui/field-error'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  reorderAgentReferences,
  removeAgentReference,
  referenceOrderPlugin,
  referenceLimitPlugin,
} from '@/pages/agent/components/composer/reference-transactions'
import { Link } from '@tanstack/react-router'
import { DocumentSourceLink, FeishuDialog } from '@/pages/integrations'
import { FeishuIcon } from '@/components/icons/feishu-icon'
import { InlineReferencePreview } from '@/components/prompt/inline-reference-preview'
import { Extension, Node, mergeAttributes, type Range } from '@tiptap/core'
import { baseKeymap } from '@tiptap/pm/commands'
import { keymap } from '@tiptap/pm/keymap'
import {
  EditorContent,
  EditorContext as TiptapEditorContext,
  ReactNodeViewRenderer,
  useEditor,
  type UseEditorOptions,
} from '@tiptap/react'
import StarterKit from '@tiptap/starter-kit'
import Placeholder from '@tiptap/extension-placeholder'
import Mention from '@tiptap/extension-mention'
import { exitSuggestion } from '@tiptap/suggestion'
import {
  useContext,
  useCallback,
  useEffect,
  useId,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { useStore } from 'zustand'
import { createStore } from 'zustand/vanilla'
import {
  Plus,
  FolderOpen,
  Upload,
  FileText,
  X,
  Grid2X2,
  ChevronRight,
  Settings,
} from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { MenuList } from '@opengencanvas/ui/components/ui/beui/menu-list'
import { useQueries } from '@tanstack/react-query'
import { EditorContext, ReferenceFocusContext } from '@/pages/canvas/components/context'
import { PromptInput } from '@/components/ui/beui/prompt-input'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ReferencePicker } from '@/components/prompt/reference-picker'
import { AgentImageReferences } from './agent-image-references'
import { AgentPromptHints, skillPlaceholder } from './agent-prompt-hints'
import { AgentSkillToken } from './agent-skill-token'
import { useAgentAttachmentUpload } from '@/pages/agent/hooks/use-agent-attachment-upload'
import { useAgentPromptSync } from '@/pages/agent/hooks/use-agent-prompt-sync'
import {
  agentContent,
  agentImages,
  agentFiles,
  readAgentContent,
} from '@/pages/agent/utils/composer'
import { getAgentFile } from '@/pages/agent/services/agent-files'
import { cn } from '@opengencanvas/ui/lib/utils'
import type {
  AgentDocumentLimits,
  AgentPromptPart,
  CreativeSkill,
} from '@opengencanvas/client/types/agent'
import type { CanvasNode } from '@/pages/canvas/editor/document'

const emptyDocument = createStore(() => ({ nodes: [] as CanvasNode[] }))
export type AgentPromptHandle = { focus: (position?: 'current' | 'end') => void }

export function AgentPromptInput({
  userId,
  supportsImages,
  maxImages,
  documentLimits,
  imageLimitMessage,
  imageOrder,
  onImageOrderChange,
  ref,
  text,
  parts,
  skill,
  onPartsChange,
  onSkillChange,
  onOpenSkills,
  onBusyChange,
  disabled,
  placeholder,
  submitDisabled: parentSubmitDisabled,
  submitLabel,
  loading,
  stopDisabled,
  onStop,
  onSubmit,
  leadingAction,
  home = false,
}: {
  userId: string
  supportsImages?: boolean
  maxImages: number
  documentLimits: AgentDocumentLimits | undefined
  imageLimitMessage: string
  imageOrder?: string[]
  onImageOrderChange: (ids: string[]) => void
  ref?: Ref<AgentPromptHandle>
  text: string
  parts?: AgentPromptPart[]
  skill?: CreativeSkill
  onPartsChange: (parts: AgentPromptPart[]) => void
  onSkillChange: (id: string) => void
  onOpenSkills?: () => void
  onBusyChange: (busy: boolean) => void
  disabled: boolean
  placeholder: string
  submitDisabled: boolean
  submitLabel?: string
  loading: boolean
  stopDisabled: boolean
  onStop: () => void
  onSubmit: () => void
  leadingAction: ReactNode
  home?: boolean
}) {
  const canvas = useContext(EditorContext)
  const focusReference = useContext(ReferenceFocusContext)
  const nodes = useStore(canvas?.document ?? emptyDocument, (state) => state.nodes)
  const input = useRef<HTMLInputElement>(null)
  const composer = useRef<HTMLDivElement>(null)
  const uploadRange = useRef<Range | null>(null)
  const [picker, setPicker] = useState<Range | null>(null)
  const [query, setQuery] = useState('')
  const [attachmentMenuOpen, setAttachmentMenuOpen] = useState(false)
  const [appsMenu, setAppsMenu] = useState(false)
  const appsTrigger = useRef<HTMLButtonElement>(null)
  const [feishuOpen, setFeishuOpen] = useState(false)
  const [error, setError] = useState('')
  const draft = useMemo<AgentPromptPart[]>(
    () => parts ?? (text ? [{ type: 'text', text }] : []),
    [parts, text],
  )
  const images = agentImages(draft, imageOrder)
  const imageNames = useMemo(
    () =>
      new Map(
        nodes.flatMap((node) =>
          node.type === 'image' && node.data.result && node.name.trim()
            ? [[node.data.result.id, node.name.trim()] as const]
            : [],
        ),
      ),
    [nodes],
  )
  const fileParts = agentFiles(draft)
  const fileQueries = useQueries({
    queries: fileParts.map((part) => ({
      queryKey: ['agent-file', userId, part.fileId],
      queryFn: ({ signal }: { signal: AbortSignal }) => getAgentFile(part.fileId, signal),
      staleTime: Infinity,
      retry: false,
    })),
  })
  const files = useMemo(
    () => fileQueries.flatMap((query) => (query.data ? [query.data] : [])),
    [fileQueries],
  )
  const messages = agentMessages.attachments
  const maxDocuments = documentLimits?.count ?? 0
  const sizes = files.map((file) => file.byteSize)
  const documentErrorId = useId()
  const documentError = documentLimitError(documentLimits, fileParts.length, sizes)
  const pendingMetadata = files.length !== fileParts.length
  const submitDisabled = parentSubmitDisabled || pendingMetadata || !!documentError
  const interaction = useRef({
    disabled,
    submitDisabled,
    loading,
    onSubmit,
    maxImages,
    maxDocuments,
    imageLimitMessage,
    placeholder,
    skill,
    onOpenSkills,
  })
  useLayoutEffect(() => {
    interaction.current = {
      disabled,
      submitDisabled,
      loading,
      onSubmit,
      maxImages,
      maxDocuments,
      imageLimitMessage,
      placeholder,
      skill,
      onOpenSkills,
    }
  })
  // oxlint-disable-next-line react/refs -- Ref reads are deferred editor callbacks; this initializer only constructs options.
  const [editorOptions] = useState<UseEditorOptions>(() => ({
    immediatelyRender: false,
    shouldRerenderOnTransaction: false,
    // Use ProseMirror commands, which leave unhandled keys without dispatching an empty transaction.
    enableCoreExtensions: { keymap: false },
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
      }),
      Extension.create({
        name: 'promptKeymap',
        addProseMirrorPlugins: () => [keymap(baseKeymap)],
      }),
      Extension.create({
        name: 'referenceOrder',
        addProseMirrorPlugins: () => [
          referenceOrderPlugin(),
          referenceLimitPlugin(interaction, setError),
        ],
        addGlobalAttributes: () => [
          { types: ['doc'], attributes: { imageOrder: { default: [], rendered: false } } },
        ],
      }),
      Placeholder.configure({ placeholder: () => interaction.current.placeholder }),
      Node.create({
        name: 'agentFile',
        group: 'inline',
        inline: true,
        atom: true,
        addAttributes: () => ({
          id: { default: null, parseHTML: (element) => element.getAttribute('data-agent-file') },
          label: { default: null, parseHTML: (element) => element.textContent },
        }),
        parseHTML: () => [{ tag: 'span[data-agent-file]' }],
        renderHTML: ({ node }) => [
          'span',
          {
            'data-agent-file': node.attrs.id,
            class:
              'mx-0.5 inline-flex max-w-full items-center rounded-[var(--radius-control)] bg-accent px-1.5 align-middle text-sm leading-[22px] text-foreground',
            contenteditable: 'false',
          },
          String(node.attrs.label ?? '文件'),
        ],
        renderText: ({ node }) => String(node.attrs.label ?? '文件'),
      }),
      Node.create({
        name: 'agentSkill',
        group: 'inline',
        inline: true,
        atom: true,
        addNodeView: () => ReactNodeViewRenderer(AgentSkillToken, { as: 'span' }),
        addAttributes: () => ({
          id: { default: null, parseHTML: (element) => element.getAttribute('data-agent-skill') },
          revision: {
            default: null,
            parseHTML: (element) => element.getAttribute('data-skill-revision'),
          },
          label: { default: null, parseHTML: (element) => element.textContent },
        }),
        parseHTML: () => [{ tag: 'span[data-agent-skill]' }],
        renderHTML: ({ node }) => [
          'span',
          {
            'data-agent-skill': node.attrs.id,
            'data-skill-revision': node.attrs.revision,
            class:
              'mr-1 inline-flex items-center rounded-[var(--radius-control)] border border-line bg-surface-hover px-1.5 py-0.5 align-middle text-sm text-foreground',
            contenteditable: 'false',
          },
          String(node.attrs.label ?? '技能'),
        ],
        renderText: () => '',
      }),
      Mention.extend({
        name: 'agentImage',
        // Native deletion and the shared keymap handle atoms; Mention's eager command
        // dispatch would redraw pending IME DOM even when there is no image to delete.
        addKeyboardShortcuts: () => ({}),
        addAttributes() {
          return {
            ...this.parent?.(),
            nodeId: {
              default: null,
              parseHTML: (element) => element.getAttribute('data-node-id'),
              renderHTML: (attributes) =>
                attributes.nodeId ? { 'data-node-id': attributes.nodeId } : {},
            },
          }
        },
      }).configure({
        deleteTriggerWithBackspace: true,
        renderText: ({ node }) => String(node.attrs.label ?? '图片'),
        renderHTML: ({ node, options }) => [
          'span',
          mergeAttributes(options.HTMLAttributes, {
            'data-type': 'agentImage',
            tabindex: '0',
            role: 'button',
            'aria-label': node.attrs.label ?? '引用图片',
            'data-id': node.attrs.id,
            'data-label': node.attrs.label,
            'data-node-id': node.attrs.nodeId,
            class:
              'mx-0.5 inline-flex h-[22px] max-w-full items-center gap-1 rounded-[var(--radius-control)] bg-accent px-1.5 align-middle text-sm leading-5 text-foreground',
          }),
          [
            'img',
            {
              src: `/api/v1/image-assets/${node.attrs.id}`,
              alt: '',
              class: 'size-3.5 shrink-0 rounded-sm object-cover',
              draggable: 'false',
            },
          ],
          [
            'span',
            { class: 'max-w-48 truncate', title: String(node.attrs.label ?? '图片') },
            String(node.attrs.label ?? '图片'),
          ],
        ],
        suggestion: {
          char: '@',
          allowedPrefixes: null,
          allow: ({ editor }) => editor.isEditable && !editor.view.composing,
          items: () => [],
          render: () => ({
            onStart: ({ range, query }) => {
              setQuery(query)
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
    content: agentContent(draft, skill, files, imageOrder, imageNames),
    editorProps: {
      decorations: ({ doc }) => {
        const current = interaction.current
        return current.disabled ? null : skillPlaceholder(doc, current.skill)
      },
      attributes: {
        role: 'textbox',
        'aria-label': '创作要求',
        'aria-multiline': 'true',
        class: cn(
          'nodrag nowheel max-h-48 w-full overflow-y-auto overscroll-contain bg-transparent py-1 text-sm text-foreground outline-none focus:outline-none focus-visible:outline-none [&_p]:m-0',
          home
            ? 'min-h-12 px-2 leading-5 [&_p.is-editor-empty:first-child]:before:pointer-events-none [&_p.is-editor-empty:first-child]:before:float-left [&_p.is-editor-empty:first-child]:before:h-0 [&_p.is-editor-empty:first-child]:before:text-muted-foreground [&_p.is-editor-empty:first-child]:before:content-[attr(data-placeholder)]'
            : 'min-h-[88px] px-1 leading-[22px]',
        ),
      },
      handleKeyDown: (view, event) => {
        if (event.isComposing || view.composing || event.keyCode === 229 || event.shiftKey)
          return false
        const current = interaction.current
        if (
          event.key === '/' &&
          !event.ctrlKey &&
          !event.metaKey &&
          !event.altKey &&
          !current.disabled &&
          current.onOpenSkills &&
          view.state.doc.firstChild?.content.size === 0 &&
          view.state.doc.childCount === 1
        ) {
          event.preventDefault()
          current.onOpenSkills()
          return true
        }
        if (event.key !== 'Enter') return false
        // Enter on a focusable image token opens/locates that resource, never sends a message.
        if (event.target instanceof Element && event.target.closest('[data-type="agentImage"]'))
          return false
        event.preventDefault()
        if (!current.submitDisabled && !current.disabled && !current.loading) current.onSubmit()
        return true
      },
    },
    onFocus: ({ editor }) => {
      if (editor.view.composing) return
      if (!readAgentContent(editor.getJSON()).parts.length)
        editor.commands.setTextSelection(editor.state.doc.content.size - 1)
    },
  }))
  const editor = useEditor(editorOptions)
  const editorContext = useMemo(() => ({ editor }), [editor])
  useEffect(() => {
    if (submitLabel && editor && !disabled) editor.commands.focus('end')
  }, [submitLabel, editor, disabled])
  useImperativeHandle(
    ref,
    () => ({
      focus: (position = 'end') => {
        editor?.commands.focus(position === 'current' ? null : 'end')
      },
    }),
    [editor],
  )
  useEffect(() => {
    if (editor && editor.isEditable === disabled) editor.setEditable(!disabled, false)
    if (disabled) setPicker(null)
  }, [disabled, editor])
  useAgentPromptSync(editor, {
    parts: draft,
    skill,
    files,
    imageOrder,
    imageNames,
    disabled,
    onPartsChange,
    onImageOrderChange,
    onSkillChange,
    onEdit: () => setError(''),
  })
  const referenceAnchor = useCallback(() => composer.current?.getBoundingClientRect() ?? null, [])
  const insert = (part: AgentPromptPart) => {
    if (!editor || part.type === 'text') return
    if (part.type === 'file') {
      if (
        !fileParts.some((file) => file.fileId === part.fileId) &&
        fileParts.length >= maxDocuments
      ) {
        setError(messages.documentCount(maxDocuments))
        return
      }
      editor
        .chain()
        .focus()
        .insertContentAt(picker ?? uploadRange.current ?? editor.state.selection, [
          { type: 'agentFile', attrs: { id: part.fileId } },
          { type: 'text', text: ' ' },
        ])
        .run()
      uploadRange.current = null
      setPicker(null)
      exitSuggestion(editor.view)
      return
    }
    if (!images.some((image) => image.assetId === part.assetId) && images.length >= maxImages) {
      setError(imageLimitMessage)
      return
    }
    const latest = part.nodeId
      ? canvas?.read().nodes.find((node) => node.id === part.nodeId)
      : undefined
    if (part.nodeId && latest?.data.result?.id !== part.assetId) {
      setError('引用图片已变更，请重新选择')
      return
    }
    editor
      .chain()
      .focus()
      .insertContentAt(picker ?? uploadRange.current ?? editor.state.selection, [
        { type: 'agentImage', attrs: { id: part.assetId, nodeId: part.nodeId ?? null } },
        { type: 'text', text: ' ' },
      ])
      .run()
    uploadRange.current = null
    setPicker(null)
    exitSuggestion(editor.view)
  }
  const removeAttachment = (type: 'agentImage' | 'agentFile', id: string) => {
    if (!editor || disabled) return
    editor.view.dispatch(removeAgentReference(editor.state.tr, type, id))
  }
  const reorderImages = (ids: string[]) => {
    if (!editor || disabled) return
    editor.view.dispatch(reorderAgentReferences(editor.state.tr, ids))
  }

  const upload = useAgentAttachmentUpload(userId, insert, onBusyChange)
  const iconOnlySubmit = !home && !submitLabel
  const candidates = nodes.filter((node) => node.type === 'image' && node.data.result)
  const openReferences = () => {
    if (!editor || disabled) return
    setAttachmentMenuOpen(false)
    setQuery('')
    const { from, to } = editor.state.selection
    setPicker({ from, to })
  }
  const attachmentMenu = (
    <Popover.Root
      open={attachmentMenuOpen && !disabled}
      onOpenChange={(next) => {
        setAttachmentMenuOpen(next)
        if (!next) setAppsMenu(false)
      }}
    >
      <Popover.Trigger asChild>
        <IconButton
          aria-label="添加文件"
          tooltipDisabled={attachmentMenuOpen}
          className={
            home
              ? 'size-11 -rotate-6 rounded-[4px] bg-contrast/10 text-soft hover:rotate-0 hover:bg-contrast/5 md:h-16 md:w-12'
              : 'size-8 rounded-full bg-contrast/4 text-muted-foreground hover:bg-accent aria-expanded:bg-accent [&_svg]:size-4.5'
          }
          disabled={disabled || upload.pending}
        >
          <Plus aria-hidden />
        </IconButton>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content
          side="top"
          align="start"
          sideOffset={8}
          collisionPadding={12}
          aria-label="添加文件"
          className="z-[110] w-60 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
          onCloseAutoFocus={(event) => {
            if (picker) event.preventDefault()
          }}
        >
          <MenuList>
            {(canvas || images.length > 0) && (
              <Button
                variant="ghost"
                className="h-10 w-full justify-start gap-2 px-3"
                onPointerEnter={() => setAppsMenu(false)}
                onClick={openReferences}
              >
                <FolderOpen className="size-3.5" />
                {supportsImages === false
                  ? canvas
                    ? '从画布选择生成参考图'
                    : '选择已引用的生成参考图'
                  : canvas
                    ? '从画布中选择'
                    : '从已引用图片中选择'}
              </Button>
            )}
            <Button
              variant="ghost"
              className="h-10 w-full justify-start gap-2 px-3"
              disabled={images.length >= maxImages && fileParts.length >= maxDocuments}
              onPointerEnter={() => setAppsMenu(false)}
              onClick={() => {
                setAttachmentMenuOpen(false)
                if (input.current) {
                  input.current.accept = 'image/png,image/jpeg,image/webp,.pdf,.docx,.txt,.md'
                  input.current.click()
                }
              }}
            >
              <Upload className="size-3.5" />
              本地上传
            </Button>
            <Popover.Root open={appsMenu} onOpenChange={setAppsMenu}>
              <Popover.Trigger asChild>
                <Button
                  ref={appsTrigger}
                  variant="ghost"
                  className="h-10 w-full justify-start gap-2 px-3"
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowRight') {
                      event.preventDefault()
                      setAppsMenu(true)
                    }
                  }}
                >
                  <Grid2X2 className="size-3.5" />
                  全部应用
                  <ChevronRight className="ml-auto size-3.5" />
                </Button>
              </Popover.Trigger>
              <Popover.Portal>
                <Popover.Content
                  side="left"
                  align="end"
                  sideOffset={12}
                  collisionPadding={12}
                  aria-label="全部应用"
                  className="z-[111] w-60 max-w-[calc(100vw-24px)] rounded-[var(--radius-dialog)] border border-border bg-popover p-2 shadow-panel"
                  onKeyDown={(event) => {
                    if (event.key === 'ArrowLeft') {
                      event.preventDefault()
                      setAppsMenu(false)
                      appsTrigger.current?.focus()
                    }
                  }}
                >
                  <MenuList>
                    <Button
                      variant="ghost"
                      className="h-10 w-full justify-start px-3"
                      disabled={fileParts.length >= maxDocuments}
                      onClick={() => {
                        if (!editor) return
                        uploadRange.current = {
                          from: editor.state.selection.from,
                          to: editor.state.selection.to,
                        }
                        setAttachmentMenuOpen(false)
                        setAppsMenu(false)
                        setFeishuOpen(true)
                      }}
                    >
                      <FeishuIcon />
                      飞书
                    </Button>
                    <Link
                      to="/integrations"
                      className="flex min-h-10 items-center gap-2 rounded-lg px-3 hover:bg-contrast/5 focus-visible:outline-1 focus-visible:outline-soft"
                      onClick={() => setAttachmentMenuOpen(false)}
                    >
                      <Settings className="size-3.5" />
                      管理应用
                    </Link>
                  </MenuList>
                </Popover.Content>
              </Popover.Portal>
            </Popover.Root>
          </MenuList>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  )
  return (
    <div ref={composer} className={cn('mx-auto w-full max-w-[860px]', home && 'max-w-none')}>
      <PromptInput
        className={cn(
          'shadow-none',
          home
            ? 'min-h-[158px] rounded-3xl border border-line bg-field bg-[radial-gradient(ellipse_at_43%_100%,#262f34,transparent_42%),linear-gradient(105deg,#1c2329,#0f171a_24%,#212a2f_82%)] p-3 focus-within:bg-field md:p-4 light:bg-field light:bg-none light:focus-within:bg-field'
            : 'min-h-[146px] border-contrast/15 bg-canvas-prompt p-2 focus-within:border-contrast/20 light:border-border light:bg-field light:focus-within:border-border-strong',
        )}
        submitVariant={home ? 'brand' : 'primary'}
        submitLabel={submitLabel}
        submitTooltip={iconOnlySubmit}
        submitClassName={cn(
          home && 'size-10 rounded-full',
          iconOnlySubmit &&
            'rounded-full disabled:pointer-events-auto disabled:bg-contrast/45 disabled:text-canvas-prompt [&_svg]:size-4.5',
        )}
        value={text}
        disabled={disabled}
        submitDisabled={submitDisabled}
        loading={loading}
        stopDisabled={stopDisabled}
        onStop={onStop}
        onSubmit={onSubmit}
        onRequestFocus={() => editor?.commands.focus()}
        beforeInput={
          <>
            {images.length > 0 && (
              <AgentImageReferences
                supportsImages={supportsImages}
                ids={images.map((image) => image.assetId)}
                disabled={disabled}
                focus={
                  focusReference
                    ? (id) => {
                        const source = images.find((image) => image.assetId === id)?.nodeId
                        if (source) focusReference(source)
                      }
                    : undefined
                }
                reorder={reorderImages}
                insert={(id) => {
                  const image = images.find((item) => item.assetId === id)
                  if (image) insert(image)
                }}
                remove={(id) => removeAttachment('agentImage', id)}
              />
            )}
            {fileParts.length > 0 && (
              <div
                role="group"
                aria-label="消息文档"
                aria-describedby={documentError ? documentErrorId : undefined}
                className="flex flex-wrap gap-1 px-2 py-1"
              >
                {fileParts.map((part, index) => (
                  <span
                    key={part.fileId}
                    className="flex max-w-full min-w-0 items-center rounded-lg border border-line"
                  >
                    <a
                      className="flex min-h-8 min-w-0 items-center gap-1 px-2 text-sm"
                      href={`/api/v1/agent/files/${part.fileId}`}
                      download
                      title={
                        files.find((file) => file.id === part.fileId)?.source
                          ? `飞书 · ${files.find((file) => file.id === part.fileId)?.source?.title}`
                          : undefined
                      }
                    >
                      <FileText className="size-3.5 shrink-0" />
                      <span className="truncate">
                        {files.find((file) => file.id === part.fileId)?.name ?? `文件 ${index + 1}`}
                      </span>
                    </a>
                    <DocumentSourceLink
                      source={files.find((file) => file.id === part.fileId)?.source}
                    />
                    <IconButton
                      className="size-8"
                      aria-label={`移除消息文档 ${index + 1}`}
                      disabled={disabled}
                      onClick={() => removeAttachment('agentFile', part.fileId)}
                    >
                      <X />
                    </IconButton>
                  </span>
                ))}
              </div>
            )}
            {fileQueries.some((query) => query.isError) && (
              <FormError>
                附件信息读取失败
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => fileQueries.forEach((query) => void query.refetch())}
                >
                  重试
                </Button>
              </FormError>
            )}
            {images.length > maxImages && <FormError>{imageLimitMessage}</FormError>}
            <FieldError id={documentErrorId}>{documentError}</FieldError>
            {(error || upload.error) && <FormError>{error || upload.error}</FormError>}
            {upload.pending && (
              <div className="flex items-center gap-2 px-2 py-1 text-sm">
                {upload.busy ? (
                  <span role="status">正在上传…</span>
                ) : (
                  <>
                    <Button size="sm" variant="ghost" onClick={() => void upload.retry()}>
                      重试上传
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => {
                        uploadRange.current = null
                        upload.cancel()
                      }}
                    >
                      取消
                    </Button>
                  </>
                )}
              </div>
            )}
          </>
        }
        editor={
          <div className={home ? 'flex min-w-0 items-start gap-3' : undefined}>
            {home && <div className="shrink-0 p-1">{attachmentMenu}</div>}
            <div className="group/prompt relative min-w-0 flex-1">
              <InlineReferencePreview
                editor={editor}
                items={images.map((image, index) => ({
                  id: image.assetId,
                  nodeId: image.nodeId,
                  label: imageNames.get(image.assetId) || `图片 ${index + 1}`,
                  url: `/api/v1/image-assets/${image.assetId}`,
                }))}
                focus={focusReference}
              />
              <EditorContent
                editor={editor}
                data-placeholder={placeholder}
                onPasteCapture={(event) => {
                  const files = Array.from(event.clipboardData.files).filter((file) =>
                    file.type.startsWith('image/'),
                  )
                  if (!files.length) {
                    for (const item of Array.from(event.clipboardData.items)) {
                      if (item.kind !== 'file' || !item.type.startsWith('image/')) continue
                      const file = item.getAsFile()
                      if (file) files.push(file)
                    }
                  }
                  if (!files.length) return
                  // Handle files before ProseMirror consumes the accompanying HTML or text.
                  event.preventDefault()
                  event.stopPropagation()
                  if (!editor || disabled || upload.pending) return
                  if (images.length >= maxImages) {
                    setError(imageLimitMessage)
                    return
                  }
                  if (files.length > 1) {
                    setError('请逐张粘贴图片')
                    return
                  }
                  setError('')
                  uploadRange.current = picker ?? {
                    from: editor.state.selection.from,
                    to: editor.state.selection.to,
                  }
                  upload.choose(files[0])
                }}
              />
              {!home && !disabled && (
                <AgentPromptHints
                  placeholder={placeholder}
                  onMention={openReferences}
                  onOpenSkills={onOpenSkills}
                />
              )}
              <input
                ref={input}
                type="file"
                accept="image/png,image/jpeg,image/webp,.pdf,.docx,.txt,.md"
                aria-label="上传 Agent 文件"
                aria-invalid={!!documentError}
                aria-describedby={documentError ? documentErrorId : undefined}
                className="hidden"
                disabled={
                  disabled ||
                  upload.pending ||
                  (images.length >= maxImages && fileParts.length >= maxDocuments)
                }
                onChange={(event) => {
                  const file = event.currentTarget.files?.[0]
                  event.currentTarget.value = ''
                  if (file) {
                    const image = file.type.startsWith('image/')
                    if (image && images.length >= maxImages) {
                      setError(imageLimitMessage)
                      return
                    }
                    if (!image) {
                      const issue = documentLimitError(documentLimits, fileParts.length + 1, [
                        ...sizes,
                        file.size,
                      ])
                      if (issue || pendingMetadata) {
                        setError(issue || messages.reading)
                        return
                      }
                    }
                    setError('')
                    uploadRange.current = picker
                    upload.choose(file)
                  }
                }}
              />
              <ReferencePicker
                layout="composer"
                open={!!picker && !disabled}
                anchor={referenceAnchor}
                query={query}
                onQueryChange={setQuery}
                onClose={(restore) => {
                  setPicker(null)
                  if (editor) {
                    exitSuggestion(editor.view)
                    if (restore) editor.commands.focus()
                  }
                }}
                onSelect={(assetId) => {
                  const referenced = images.find((image) => image.assetId === assetId)
                  const node = candidates.find((node) => node.data.result!.id === assetId)
                  if (referenced) insert(referenced)
                  else if (node) insert({ type: 'image', assetId, nodeId: node.id })
                }}
                kinds={canvas && maxImages > 0 ? ['image'] : []}
                items={[
                  ...images.map((image, index) => ({
                    id: image.assetId,
                    label: imageNames.get(image.assetId) || `图片 ${index + 1}`,
                    kind: 'image' as const,
                    thumbnail: `/api/v1/image-assets/${image.assetId}`,
                    referenced: true,
                  })),
                  ...candidates
                    .filter(
                      (node, index, all) =>
                        !images.some((image) => image.assetId === node.data.result!.id) &&
                        all.findIndex((item) => item.data.result!.id === node.data.result!.id) ===
                          index,
                    )
                    .map((node) => ({
                      id: node.data.result!.id,
                      label: node.name,
                      kind: 'image' as const,
                      thumbnail: node.data.result!.url,
                      referenced: false,
                      issue: images.length >= maxImages ? imageLimitMessage : undefined,
                    })),
                ]}
                empty={
                  maxImages === 0
                    ? imageLimitMessage
                    : canvas
                      ? '暂无可引用图片'
                      : '上传图片后可在此引用'
                }
                limit={`图片 ${images.length}/${maxImages}`}
                onUpload={
                  maxImages > images.length
                    ? () => {
                        if (input.current) {
                          input.current.accept = 'image/png,image/jpeg,image/webp'
                          input.current.click()
                        }
                      }
                    : undefined
                }
              />
            </div>
          </div>
        }
        leadingAction={
          <>
            {!home && attachmentMenu}
            <TiptapEditorContext value={editorContext}>{leadingAction}</TiptapEditorContext>
          </>
        }
      />
      <FeishuDialog
        open={feishuOpen}
        onOpenChange={setFeishuOpen}
        userId={userId}
        onImported={(file) => insert({ type: 'file', fileId: file.id })}
        onBusyChange={onBusyChange}
      />
    </div>
  )
}
