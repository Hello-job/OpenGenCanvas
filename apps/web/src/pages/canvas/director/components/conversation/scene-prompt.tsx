import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { lazy, Suspense, useContext, useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import {
  AtSign,
  Box,
  Camera,
  MessageSquare,
  SlidersHorizontal,
  RotateCcw,
  UserRound,
  X,
} from 'lucide-react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { MessageScroller } from '@/components/ui/beui/message-scroller'
import { AgentUserMessage } from '@/pages/agent/components/conversation/agent-user-message'
import { PromptInput } from '@/components/ui/beui/prompt-input'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from '@/components/ui/dropdown-menu'
import { FloatingAgentPanel, FloatingAgentHeader } from '@/components/agent/floating-agent-panel'
import { Select, SelectContent, SelectTrigger } from '@opengencanvas/ui/components/ui/beui/select'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import { DirectorChatTurn } from '@/pages/canvas/director/components/conversation/chat-turn'
import { DirectorConversationHeader } from '@/pages/canvas/director/components/conversation/conversation-header'
import { DirectorReferencePicker } from '@/pages/canvas/director/components/conversation/reference-picker'
import {
  DirectorSceneSkills,
  directorSkillPrefix,
} from '@/pages/canvas/director/components/conversation/scene-skills'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'
const ResultPreview = lazy(
  () => import('@/pages/canvas/director/components/conversation/result-preview'),
)

export function DirectorScenePrompt({
  controller: c,
  container,
  onCollapse,
}: {
  controller: DirectorGenerationController
  onCollapse?: () => void
  container?: HTMLElement | null
}) {
  const editor = useCanvasEditor()
  const { options, selectedLabel } = modelChoices(c.models, c.model)
  const persistence = useContext(PersistenceContext)
  const saveError =
    persistence?.status.mode === 'error' || persistence?.status.mode === 'conflict'
      ? persistence.status.message
      : ''
  const writable = useStore(editor.session, (state) => state.writable)
  const nodes = useStore(editor.document, (state) => state.nodes)
  const confirm = useAppConfirmation()
  const scopeId = useStore(editor.session, (state) => state.scopeId)
  const preferenceKey = scopeId && `opengencanvas:director:model-confirm:${scopeId}`
  const [confirmModel, setConfirmModel] = useState(false)
  useEffect(() => {
    try {
      setConfirmModel(!!preferenceKey && localStorage.getItem(preferenceKey) === 'true')
    } catch {
      setConfirmModel(false)
    }
  }, [preferenceKey])
  const changeConfirmation = (enabled: boolean) => {
    setConfirmModel(enabled)
    try {
      if (preferenceKey) localStorage.setItem(preferenceKey, String(enabled))
    } catch {
      /* This session still uses the selected preference. */
    }
  }
  const [attachmentBusy, setAttachmentBusy] = useState(false)
  const skill = directorSkillPrefix(c.node.data.prompt)
  const draft = skill ? c.node.data.prompt.slice(skill.length + 1) : c.node.data.prompt
  const visible = !!onCollapse || c.chatOpen
  const [mentionsOpen, setMentionsOpen] = useState(false)
  const [skillsOpen, setSkillsOpen] = useState(false)
  const [unread, setUnread] = useState(false)
  const trigger = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const scroll = useRef<HTMLElement>(null)
  const [following, setFollowing] = useState(true)
  const objects = c.node.data.director?.project.objects ?? []
  const images = nodes.filter(
    (node) => node.type === 'image' && node.data.result && !node.data.layerComposition,
  )
  const catalogIssue = c.catalog.isError
    ? '文本模型读取失败'
    : c.catalog.data && (!c.catalog.data.available || !c.models.length)
      ? c.reference
        ? '没有支持图片的可用文本模型'
        : '暂无可用模型'
      : ''
  const lastTurn = c.turns.at(-1)
  const version = JSON.stringify([
    lastTurn?.run.eventCursor,
    lastTurn?.steps.map((step) => [step.id, step.outcome, step.previewText?.length]),
    c.issue?.message,
  ])
  const activityVersion = useRef(version)
  const hasActivity = !!lastTurn || !!c.issue
  useEffect(() => {
    const changed = activityVersion.current !== version
    activityVersion.current = version
    if (visible && following) {
      setUnread(false)
    } else if (changed && hasActivity) setUnread(true)
  }, [version, visible, following, hasActivity])
  const collapse = () => {
    if (onCollapse) {
      onCollapse()
      return
    }
    c.setChatOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }
  const panel = (
    <div
      data-director-chat
      data-canvas-controls
      className="flex h-full min-h-0 min-w-0 flex-1 flex-col text-sm text-foreground"
    >
      {onCollapse ? (
        <DirectorConversationHeader
          controller={c}
          container={container}
          onCollapse={collapse}
          disabled={!writable || c.busy}
          confirmModel={confirmModel}
          onConfirmModelChange={changeConfirmation}
        />
      ) : (
        <FloatingAgentHeader title="3D Agent" onClose={collapse} />
      )}
      <div className="relative flex min-h-0 flex-1 flex-col">
        <MessageScroller
          viewportRef={scroll}
          label="导演台对话记录"
          smooth={false}
          followThreshold={48}
          onFollowChange={setFollowing}
          className="min-h-0 flex-1"
          viewportClassName="overscroll-contain px-4 py-2"
          viewportProps={{ tabIndex: 0 }}
        >
          {c.turns.map((turn) => (
            <DirectorChatTurn key={turn.run.id} turn={turn} controller={c} readOnly={!writable} />
          ))}
          {c.viewingRequest !== false &&
            c.request &&
            !c.turns.some((turn) => turn.run.requestId === c.request!.requestId) && (
              <article className="space-y-3 py-3">
                <AgentUserMessage id={c.request.requestId} text={c.request.prompt} />
                <p role="status" className="text-soft">
                  {c.busy ? '提交中…' : c.detail.isFetching ? '核对状态中…' : '请求尚未确认'}
                </p>
                {!c.busy && (
                  <div className="flex flex-wrap gap-1">
                    <Button size="sm" variant="ghost" onClick={() => void c.refresh()}>
                      核对状态
                    </Button>
                    {c.detail.isError && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={!writable}
                        onClick={() => void c.submit(true)}
                      >
                        重试提交
                      </Button>
                    )}
                  </div>
                )}
              </article>
            )}
          {c.issue && !c.turns.some((turn) => turn.run.requestId === c.issue!.requestId) && (
            <Alert className="py-2">
              {c.issue.message}
              {c.issue.kind === 'save' && (
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={c.busy || !writable}
                  onClick={() => void c.retrySave()}
                >
                  重试保存
                </Button>
              )}
            </Alert>
          )}
          {(catalogIssue || c.conversation.isError) && (
            <Alert className="flex items-center justify-between gap-2 py-2">
              <span>{catalogIssue || '对话读取失败'}</span>
              <IconButton
                aria-label="重新读取"
                onClick={() => {
                  void c.catalog.refetch()
                  void c.conversation.refetch()
                }}
              >
                <RotateCcw />
              </IconButton>
            </Alert>
          )}
          {saveError && c.issue?.kind !== 'save' && (
            <Alert className="space-y-2 py-2">
              <p className="text-warning">{saveError}</p>
              <Button
                size="sm"
                variant="secondary"
                disabled={!writable || c.busy}
                onClick={() => void c.retrySave()}
              >
                重试保存
              </Button>
            </Alert>
          )}
          {!writable && (
            <p role="status" className="py-2 text-soft">
              编辑资格已失效，草稿已保留
            </p>
          )}
        </MessageScroller>
        {unread && !following && (
          <div className="flex justify-center pb-2">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => {
                setFollowing(true)
                setUnread(false)
                if (scroll.current) scroll.current.scrollTop = scroll.current.scrollHeight
              }}
            >
              回到最新
            </Button>
          </div>
        )}
      </div>
      <div className="shrink-0 p-3">
        <PromptInput
          inputRef={input}
          aria-label="场景提示词"
          value={draft}
          onValueChange={(value) => {
            c.setDraft(skill ? skill + '：' + value : value)
            if (!onCollapse) c.setChatOpen(true)
          }}
          placeholder="输入想法、剧本或上传参考"
          maxLength={8000 - (skill ? skill.length + 1 : 0)}
          minRows={2}
          maxRows={6}
          className="min-h-40 min-w-0 rounded-[var(--radius-composer)] border border-border bg-field px-2 py-2 shadow-none focus-within:border-border-strong"
          submitVariant="primary"
          submitClassName="rounded-full"
          disabled={!writable}
          loading={c.running}
          stopDisabled={!writable || c.busy || !!c.activeTurn?.run.stopRequested}
          onStop={() => void c.stop()}
          submitDisabled={
            attachmentBusy ||
            !c.canSend ||
            !c.model ||
            !c.catalog.data?.available ||
            c.catalog.isError ||
            c.conversation.isError ||
            !c.conversation.data
          }
          onSubmit={() => c.submit()}
          onKeyDown={(event) => {
            if (event.nativeEvent.isComposing) return
            if (!event.altKey && !event.metaKey && !event.ctrlKey) {
              if (event.key === '/') {
                event.preventDefault()
                setSkillsOpen(true)
                return
              }
              if (event.key === '@' && (objects.length || (images.length && !c.reference))) {
                event.preventDefault()
                setMentionsOpen(true)
                return
              }
            }
            if (event.key === 'Escape') {
              event.preventDefault()
              event.stopPropagation()
              collapse()
            }
          }}
          beforeInput={
            <>
              {skill && (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  aria-label={`移除技能 ${skill}`}
                  disabled={!writable}
                  className="mb-1 w-fit gap-1 px-2"
                  onClick={() => c.setDraft(draft)}
                >
                  {skill}
                  <X />
                </Button>
              )}
              {c.reference && (
                <div className="mb-2 flex w-fit max-w-full items-center gap-2 rounded-xl bg-contrast/5 pl-2">
                  <img src={c.reference.url} alt="" className="size-8 rounded object-cover" />
                  <span className="max-w-40 truncate">{c.reference.label}</span>
                  <IconButton
                    aria-label="移除场景参考图"
                    disabled={!writable || c.busy}
                    onClick={() => editor.commands.removeEdges([c.reference!.edgeId])}
                  >
                    <X />
                  </IconButton>
                </div>
              )}
            </>
          }
          leadingAction={
            <>
              <DirectorReferencePicker
                node={c.node}
                container={container}
                disabled={!writable || c.busy || !!c.reference}
                onBusy={setAttachmentBusy}
              />
              <DirectorSceneSkills
                open={skillsOpen}
                onOpenChange={setSkillsOpen}
                focusInput={() => input.current?.focus({ preventScroll: true })}
                selected={skill}
                container={container}
                disabled={!writable}
                onChoose={(next) => {
                  if (draft.length + next.length + 1 > 8000) return
                  c.setDraft(next ? next + '：' + draft : draft)
                  requestAnimationFrame(() => input.current?.focus({ preventScroll: true }))
                }}
              />
              <Select
                value={c.modelId}
                onValueChange={async (id) => {
                  if (id === c.modelId) return
                  if (
                    !confirmModel ||
                    (await confirm({ title: '切换推理模型？', confirmLabel: '切换模型' }))
                  )
                    c.setModelId(id)
                }}
                disabled={!writable || c.busy || !c.models.length}
              >
                <SelectTrigger
                  aria-label={c.model ? `模型与偏好 · ${selectedLabel}` : '模型与偏好'}
                  className="size-8 justify-center rounded-lg border-0 bg-transparent px-0 [&>span[aria-hidden]]:hidden"
                >
                  {c.model ? (
                    <ModelIcon model={c.model} />
                  ) : (
                    <span>
                      <SlidersHorizontal className="size-3.5" />
                    </span>
                  )}
                </SelectTrigger>
                <SelectContent className="z-[1400] min-w-44">
                  {options.map((option) => (
                    <ModelSelectItem key={option.item.id} option={option} />
                  ))}
                </SelectContent>
              </Select>
              <DropdownMenu open={mentionsOpen} onOpenChange={setMentionsOpen}>
                <DropdownMenuTrigger asChild>
                  <IconButton
                    aria-label="引用素材"
                    disabled={!writable || (!objects.length && (!images.length || !!c.reference))}
                  >
                    <AtSign />
                  </IconButton>
                </DropdownMenuTrigger>

                <DropdownMenuContent
                  container={container}
                  onCloseAutoFocus={(e) => {
                    e.preventDefault()
                    input.current?.focus({ preventScroll: true })
                  }}
                  side="top"
                  sideOffset={8}
                  aria-label="引用素材"
                  className="z-[1600] max-h-64 w-64 overflow-y-auto border border-border bg-popover p-2 shadow-panel"
                >
                  {objects.map((object) => {
                    const Icon =
                      object.kind === 'camera'
                        ? Camera
                        : object.kind === 'character'
                          ? UserRound
                          : Box
                    return (
                      <DropdownMenuItem
                        key={object.id}
                        className="w-full justify-start"
                        disabled={
                          c.node.data.prompt.length + object.name.length + object.id.length + 6 >
                          8000
                        }
                        onSelect={() => {
                          const textarea = input.current
                          const start = textarea?.selectionStart ?? draft.length
                          const end = textarea?.selectionEnd ?? start
                          const mention = `@${object.name}[${object.id}] `
                          c.setDraft(
                            (skill ? skill + '：' : '') +
                              draft.slice(0, start) +
                              mention +
                              draft.slice(end),
                          )
                          setMentionsOpen(false)
                          requestAnimationFrame(() => {
                            input.current?.focus({ preventScroll: true })
                            input.current?.setSelectionRange(
                              start + mention.length,
                              start + mention.length,
                            )
                          })
                        }}
                      >
                        <Icon className="size-3.5 shrink-0" />
                        <span className="truncate">{object.name}</span>
                      </DropdownMenuItem>
                    )
                  })}
                  {!c.reference &&
                    images.map((image) => (
                      <DropdownMenuItem
                        key={image.id}
                        className="h-auto min-h-10 w-full justify-start"
                        onSelect={() => {
                          editor.commands.connect(image.id, c.node.id)
                          setMentionsOpen(false)
                        }}
                      >
                        <img
                          src={image.data.result!.url}
                          alt=""
                          className="size-8 rounded object-cover"
                        />
                        <span className="truncate">{image.name}</span>
                      </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
              </DropdownMenu>
            </>
          }
        />
      </div>
    </div>
  )
  return (
    <>
      {onCollapse ? (
        panel
      ) : (
        <>
          <IconButton
            ref={trigger}
            aria-label="导演台 Agent"
            aria-expanded={c.chatOpen}
            aria-controls={`director-agent-${c.node.id}`}
            className="relative"
            onClick={() => (c.chatOpen ? collapse() : c.setChatOpen(true))}
          >
            <MessageSquare />
            {(c.running || unread || c.issue || catalogIssue) && (
              <span
                aria-hidden="true"
                className="absolute top-1 right-1 size-1.5 rounded-full bg-contrast/70"
              />
            )}
          </IconButton>
          <FloatingAgentPanel
            open={c.chatOpen}
            onClose={collapse}
            id={`director-agent-${c.node.id}`}
            label="导演台 Agent"
            container={container}
            layerClassName="z-[140]"
          >
            {panel}
          </FloatingAgentPanel>
        </>
      )}
      {c.preview && (
        <Suspense
          fallback={
            <span role="status" className="sr-only">
              加载场景预览
            </span>
          }
        >
          <ResultPreview
            current={c.node.data.director!}
            candidate={c.preview.director}
            busy={c.busy || !writable}
            onClose={c.closePreview}
            onApply={() => void c.confirmPreview()}
          />
        </Suspense>
      )}
    </>
  )
}
