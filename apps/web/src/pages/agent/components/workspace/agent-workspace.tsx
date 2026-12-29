import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
import { useAgentBudget } from '@/pages/agent/hooks/use-agent-budget'
import { billing } from '@/i18n/messages/billing'
import { MediaEstimate } from '../media/media-estimate'
import { agentMessages } from '@/i18n/messages/agent'
import { canvasMessages } from '@/i18n/messages/canvas'
import { ImageCrewLine } from '@/pages/agent/components/canvas/image-crew-line'
import { useCanvasMeeting } from '@/pages/agent/components/canvas/canvas-meeting'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { MediaFollowupContext } from '@/pages/agent/components/media/media-followup-context'
import {
  mediaFollowupLabels,
  mediaFollowupModes,
  mediaFollowupPrompt,
  type MediaFollowupMode,
} from '@/pages/agent/utils/media-followup'
import { pendingMediaApproval, splitSessionTodos } from '@/pages/agent/utils/interaction-dock'
import { MediaBatchCard } from '@/pages/agent/components/media/media-batch-card'
import { MediaRequestCard } from '@/pages/agent/components/media/media-request-card'
import { useCallback, useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useBlocker } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowRight, Plus, Minus, X } from 'lucide-react'
import { AgentEntranceGlow } from '@/pages/agent/components/workspace/agent-entrance-glow'
import { AgentOrb } from '@/pages/agent/components/workspace/agent-orb'
import { CanvasAgentWelcome } from '@/pages/agent/components/canvas/canvas-agent-welcome'
import { AgentHistoryPopover } from '@/pages/agent/components/workspace/agent-history-popover'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import {
  AgentPromptInput,
  type AgentPromptHandle,
} from '@/pages/agent/components/composer/agent-prompt-input'
import {
  PromptControls,
  type ComposerMenu,
} from '@/pages/agent/components/composer/prompt-controls'
import {
  agentFiles,
  agentImages,
  parseAgentParts,
  renderAgentPrompt,
  validAgentImageOrder,
} from '@/pages/agent/utils/composer'
import {
  agentOriginalDraft,
  rejectedRequest,
  agentRecoveryParts,
  agentRecoveryMedia,
  type AgentConversationDraft,
} from '@/pages/agent/utils/recovery'
import {
  defaultAgentMedia,
  agentMediaPreferences,
  selectedAgentModels,
  agentMediaSelectionChanged,
} from '@/pages/agent/utils/media-selection'
import { PersistenceContext } from '@/pages/canvas/components/context'
import { useAgentMedia, useAgentMediaModels } from '@/pages/agent/hooks/use-agent-media'
import { useAgentSubmission } from '@/pages/agent/hooks/use-agent-submission'
import { useAgentWorkspace } from '@/pages/agent/hooks/use-agent-workspace'
import { agentRunActive, publicText } from '@/pages/agent/utils/presentation'
import { agentProjectDraftKey, type AgentProjectDraft } from '@/pages/agent/session/project-draft'
import { stopAgentRun, getAgentSessionCanvasOperations } from '@/pages/agent/services/agent'
import { SessionTodos } from '@/pages/agent/components/run/session-todos'
import { CreditShortfallCard } from '@/pages/agent/components/conversation/credit-shortfall-card'
import { RunIssueCard } from '@/pages/agent/components/conversation/run-issue-card'
import { AgentTurns } from '@/pages/agent/components/run/agent-turns'
import { StudioEntry } from '@/pages/agent/components/studio/studio-entry'
import { AgentQuestionPopover } from '@/pages/agent/components/interaction/agent-question-popover'
import { cn } from '@opengencanvas/ui/lib/utils'
import { MessageScroller } from '@/components/ui/beui/message-scroller'
import { useAgentSessionStream } from '@/pages/agent/hooks/use-agent-session-stream'
import type {
  CreativeSkill,
  AgentInput,
  AgentRun,
  AgentRunDetail,
  AgentMediaOptions,
  AgentMediaRequest,
} from '@opengencanvas/client/types/agent'

const emptySkills: CreativeSkill[] = []

function revealShortfall(node: HTMLDivElement | null) {
  node?.scrollIntoView?.({ block: 'nearest' })
}

export function AgentWorkspace({
  userId,
  sessionId,
  onSessionChange,
  floating = false,
  greetingName,
  visible = true,
  onMinimize,
  prepareCanvas,
  home = false,
  homeReadOnly = false,
  homeSkillRequest,
  onHomeBusyChange,
  onHomeDirtyChange,
  initialSkill,
  onStartProject,
  conversationDraft,
  projectDraft,
  projectWritable = false,
}: {
  userId: string
  sessionId?: string
  onSessionChange: (id?: string, draft?: AgentConversationDraft) => void | Promise<void>
  floating?: boolean
  greetingName?: string
  visible?: boolean
  onMinimize?: () => void
  prepareCanvas?: (options: AgentMediaOptions) => Promise<NonNullable<AgentMediaOptions['context']>>
  initialSkill?: string
  home?: boolean
  homeReadOnly?: boolean
  homeSkillRequest?: { skill: CreativeSkill }
  onHomeBusyChange?: (busy: boolean) => void
  onHomeDirtyChange?: (dirty: boolean) => void
  onStartProject?: (draft: AgentProjectDraft, title?: string) => Promise<void>
  conversationDraft?: AgentConversationDraft
  projectDraft?: AgentProjectDraft
  projectWritable?: boolean
}) {
  const TitleTag = floating ? 'h2' : 'h1'
  const client = useQueryClient()
  const persistence = useContext(PersistenceContext)
  const canvasId = persistence?.controller.canvasId
  const projectInput = projectDraft?.input
  const initialInput = conversationDraft ?? projectInput
  const projectDraftKey =
    canvasId && projectDraft ? agentProjectDraftKey(userId, canvasId) : undefined
  const projectStarted = useRef(false)
  const clearProjectDraft = useCallback(() => {
    if (!projectDraftKey) return
    projectStarted.current = true
    try {
      sessionStorage.removeItem(projectDraftKey)
    } catch {
      // Keep the accepted session available even if draft storage is unavailable.
    }
  }, [projectDraftKey])
  const [skillDraft, setSkillDraft] = useState<{ sessionId?: string; id: string } | null>(() => {
    const id = initialInput?.skillId || initialSkill
    return !sessionId && id ? { id } : null
  })
  const setSkillId = (id: string) => {
    setSkillDraft({ sessionId, id })
    setMediaDraft({ sessionId, options: { ...savedMediaOptions, skillStyleId: undefined } })
  }
  const [mediaDraft, setMediaDraft] = useState<{
    sessionId?: string
    options: AgentMediaOptions
  } | null>(() => (initialInput?.mediaOptions ? { options: initialInput.mediaOptions } : null))
  const [followupDraft, setFollowupDraft] = useState<{
    sessionId: string
    request: AgentMediaRequest
    mode: MediaFollowupMode
    index: number
  } | null>(null)
  const followup = followupDraft?.sessionId === sessionId ? followupDraft : null
  const [visibleTurns, setVisibleTurns] = useState(10)
  const [stopping, setStopping] = useState(false)
  const [uploadingAttachments, setUploadingAttachments] = useState(false)
  const [preparingCanvas, setPreparingCanvas] = useState(false)
  const preparingLock = useRef(false)
  const inputRef = useRef<AgentPromptHandle>(null)
  const acceptingNavigation = useRef(false)
  const data = useAgentWorkspace(userId, sessionId, visibleTurns, canvasId)
  const meeting = useCanvasMeeting(data.session.data?.runs)
  const verifiedSessionId = data.session.isSuccess ? sessionId : undefined
  const connection = useAgentSessionStream(userId, verifiedSessionId, canvasId)
  const refreshSession = useCallback(
    async (run: AgentRun) => {
      await Promise.all([
        client.invalidateQueries({ queryKey: ['agent-sessions', userId] }),
        client.invalidateQueries({ queryKey: ['agent-session', userId, run.sessionId] }),
      ])
    },
    [client, userId],
  )
  const onAccepted = useCallback(
    async (run: AgentRun) => {
      clearProjectDraft()
      setFollowupDraft(null)
      setSkillDraft({ sessionId: run.sessionId, id: '' })
      await refreshSession(run)
      setMediaDraft(null)
      acceptingNavigation.current = true
      try {
        await onSessionChange(run.sessionId)
      } finally {
        acceptingNavigation.current = false
      }
    },
    [clearProjectDraft, refreshSession, onSessionChange],
  )
  const submission = useAgentSubmission(userId, onAccepted, canvasId, initialInput)
  useEffect(() => {
    if (conversationDraft && !sessionId && submission.ready) inputRef.current?.focus()
  }, [conversationDraft, sessionId, submission.ready])
  useBlocker({
    shouldBlockFn: () => !home && !acceptingNavigation.current && uploadingAttachments,
    enableBeforeUnload:
      !home && (!!submission.text.trim() || uploadingAttachments) && !submission.pending,
  })
  const [draftModelId, setDraftModelId] = useState(initialInput?.modelId)
  const locked =
    homeReadOnly ||
    submission.busy ||
    !!submission.pending ||
    !submission.ready ||
    uploadingAttachments ||
    preparingCanvas
  const dirty =
    !submission.pending &&
    !!(
      submission.text.trim() ||
      submission.parts?.length ||
      skillDraft?.id ||
      mediaDraft ||
      draftModelId
    )
  useEffect(() => {
    onHomeDirtyChange?.(dirty)
  }, [dirty, onHomeDirtyChange])
  useEffect(() => {
    onHomeBusyChange?.(uploadingAttachments || preparingCanvas || submission.busy)
  }, [uploadingAttachments, preparingCanvas, submission.busy, onHomeBusyChange])
  const current = data.session.data?.session
  const pendingInput = submission.pending
  const savedMediaOptions = pendingInput
    ? (pendingInput.mediaOptions ?? { permissionMode: 'manual' as const })
    : mediaDraft && mediaDraft.sessionId === sessionId
      ? mediaDraft.options
      : (current?.mediaOptions ?? { permissionMode: 'manual' as const })
  const skills = data.skills.data?.skills ?? emptySkills
  const skillId = pendingInput
    ? (pendingInput.skillId ?? '')
    : skillDraft && skillDraft.sessionId === sessionId
      ? skillDraft.id
      : ''
  const selectedSkill = skills.find((skill) => skill.id === skillId)
  const models = data.catalog.data?.models ?? []
  const selectedModel = pendingInput
    ? models.find((model) => model.id === pendingInput.modelId)
    : sessionId
      ? models.find((model) => model.id === current?.modelId)
      : draftModelId
        ? models.find((m) => m.id === draftModelId)
        : models[0]
  const active = data.session.data?.runs.find(agentRunActive)
  const activeDetail = data.details.find((detail) => detail.data?.run.id === active?.id)
  const studioRun = active ?? data.runs.at(-1)
  const studioDetail = active ? activeDetail : data.details.at(-1)
  const pendingQuestion = activeDetail?.data?.interactions?.find(
    (question) => question.status === 'pending',
  )
  const canvasOperations = useQuery({
    queryKey: ['agent-session-canvas-operations', userId, verifiedSessionId, canvasId],
    queryFn: ({ signal }) => getAgentSessionCanvasOperations(verifiedSessionId!, signal, canvasId),
    enabled: !!verifiedSessionId,
    retry: false,
    refetchInterval: 1500,
  })
  const mediaCatalog = useAgentMediaModels(userId, persistence?.controller.canvasId)
  // Recovery must display the frozen request, including an explicitly absent skill/model,
  // rather than the new-dialog defaults. Retrying always sends that same frozen body.
  const mediaOptions = pendingInput
    ? savedMediaOptions
    : defaultAgentMedia(
        {
          ...savedMediaOptions,
          skillStyleId: selectedSkill?.styles?.length ? savedMediaOptions.skillStyleId : undefined,
        },
        mediaCatalog.data?.models ?? [],
      )
  const selectedStyle = selectedSkill?.styles?.find(
    (style) => style.id === mediaOptions.skillStyleId,
  )
  const styleImageCount = followup ? 0 : (selectedStyle?.referenceImageIds.length ?? 0)
  const candidateModels = selectedAgentModels(mediaOptions, mediaCatalog.data?.models ?? [])
  const mediaChanged = agentMediaSelectionChanged(mediaOptions, mediaCatalog.data?.models ?? [])
  const reasoningChanged = !!(
    mediaOptions.reasoningEffort &&
    mediaOptions.reasoningEffort !== 'provider-default' &&
    selectedModel &&
    !selectedModel.allowedReasoningEfforts?.includes(mediaOptions.reasoningEffort)
  )
  const imageModels = candidateModels.filter((model) => model.kind === 'image')
  const mediaRequests = useAgentMedia(userId, verifiedSessionId, !!active, canvasId)
  const approval = pendingMediaApproval(
    mediaRequests.data?.requests ?? [],
    active,
    canvasOperations.data?.operations ?? [],
  )
  const approvalPreparation = canvasOperations.data?.operations.find(
    (op) => op.stepId === approval[0]?.stepId,
  )
  const todoGroups = splitSessionTodos(data.todos.data, active)
  const canResume =
    data.session.data?.runs.at(-1)?.recoveryAction !== 'check_result' &&
    !mediaRequests.data?.requests.some((request) => request.generation?.status === 'uncertain')
  const unavailable =
    !data.catalog.data?.available || !selectedModel || (!selectedSkill && !!skillId)
  const readError =
    data.catalog.error ||
    data.skills.error ||
    mediaCatalog.error ||
    (sessionId ? data.session.error : null)
  const totalImageLimit = selectedModel?.supportsImages
    ? (selectedModel.maxImages ?? 0)
    : Math.max(0, ...imageModels.map((model) => model.maxImages ?? 0))
  const maxImages = Math.max(0, totalImageLimit - styleImageCount)
  const styleError =
    !followup && mediaOptions.skillStyleId
      ? !selectedStyle
        ? agentMessages.workspace.unavailableStyle
        : !imageModels.some(
              (model) =>
                (model.maxImages ?? 0) >=
                styleImageCount + agentImages(submission.parts ?? []).length,
            )
          ? agentMessages.workspace.styleRequiresTwoReferences
          : totalImageLimit < styleImageCount
            ? agentMessages.workspace.insufficientStyleReferenceSlots
            : ''
      : ''
  const imageLimitMessage =
    maxImages > 0
      ? agentMessages.workspace.imageLimit(maxImages)
      : selectedModel?.supportsImages
        ? agentMessages.workspace.imageLimitMissing
        : agentMessages.workspace.referenceModelRequired
  const notifications = useNotifications()
  const [blockedRequest, setBlockedRequest] = useState<string>()
  const [composerMenu, setComposerMenu] = useState<ComposerMenu>(null)
  const controlsDisabled =
    locked || !!active || !!readError || (!!sessionId && data.session.isPending)
  const balanceRejected = submission.errorCode === 'credit_insufficient'
  function clearShortfall() {
    setBlockedRequest(undefined)
    if (balanceRejected) submission.setError('')
  }
  const automatic = mediaOptions.permissionMode === 'automatic'
  const estimateBudget = !!(
    visible &&
    !active &&
    !homeReadOnly &&
    !pendingInput &&
    selectedModel &&
    !unavailable
  )
  const fileIds = agentFiles(submission.parts ?? []).map((part) => part.fileId)
  const budget = useAgentBudget(
    userId,
    estimateBudget,
    selectedModel,
    submission.text,
    styleImageCount + agentImages(submission.parts ?? []).length,
    fileIds,
    mediaOptions.reasoningEffort,
    automatic,
  )
  const showShortfall =
    !home &&
    (balanceRejected ||
      (blockedRequest === budget.requestId && !!(budget.shortfall || budget.error)))
  const shortfallCard = showShortfall && (
    <div
      ref={revealShortfall}
      className="my-3 scroll-mb-3"
      data-slot="message"
      data-from="assistant"
    >
      <CreditShortfallCard estimate={budget.shortfall}>
        {!sessionId &&
          models.length > 1 &&
          budget.shortfall &&
          BigInt(budget.shortfall.available) > 0n && (
            <Button
              size="sm"
              variant="ghost"
              className="px-2 text-soft @min-[390px]:px-3.5"
              disabled={locked || !!active || !!readError}
              onClick={() => setComposerMenu('models')}
            >
              {billing.changeModel}
            </Button>
          )}
      </CreditShortfallCard>
    </div>
  )
  const canSend =
    !styleError &&
    !(
      selectedSkill?.id === 'ecommerce-image' &&
      !prepareCanvas &&
      ((!mediaOptions.referenceImageId && !agentImages(submission.parts ?? []).length) ||
        !imageModels.length)
    ) &&
    agentImages(submission.parts ?? []).length <= maxImages &&
    fileIds.length <= (selectedModel?.documentLimits?.count ?? 0) &&
    !locked &&
    !active &&
    !unavailable &&
    mediaCatalog.isSuccess &&
    !mediaChanged &&
    !reasoningChanged &&
    !readError &&
    (!sessionId || (data.session.isSuccess && !current?.scopeConflict)) &&
    submission.text.trim().length > 0
  const navigateToSession = async (id?: string, draft?: AgentConversationDraft) => {
    if (locked || acceptingNavigation.current) return false
    acceptingNavigation.current = true
    try {
      await onSessionChange(id, draft)
      if (meeting?.requestId) meeting.dismiss()
      clearProjectDraft()
      submission.setText(draft?.text ?? '')
      if (draft?.parts) {
        submission.setParts(draft.parts)
        if (draft.imageOrder) submission.setImageOrder(draft.imageOrder)
      }
      submission.setError('')
      setBlockedRequest(undefined)
      setFollowupDraft(null)
      setVisibleTurns(10)
      setMediaDraft(draft?.mediaOptions ? { options: draft.mediaOptions } : null)
      setSkillDraft(draft?.skillId ? { id: draft.skillId } : null)
      setDraftModelId(draft?.modelId)
      return true
    } finally {
      acceptingNavigation.current = false
    }
  }
  const selectChatModel = (id: string, reasoningEffort: AgentMediaOptions['reasoningEffort']) => {
    if (sessionId || locked) return
    const model = models.find((candidate) => candidate.id === id)
    if (!model) return
    clearShortfall()
    setDraftModelId(id)
    if (reasoningEffort !== savedMediaOptions.reasoningEffort)
      setMediaDraft({ sessionId, options: { ...savedMediaOptions, reasoningEffort } })
  }
  const compose = async (text: string) => {
    clearShortfall()
    setFollowupDraft(null)
    submission.setText(text)
    inputRef.current?.focus()
  }
  const appliedSkill = useRef<typeof homeSkillRequest>(undefined)
  useEffect(() => {
    if (
      !homeSkillRequest ||
      !visible ||
      locked ||
      appliedSkill.current === homeSkillRequest ||
      !skills.some((s) => s.id === homeSkillRequest.skill.id)
    )
      return
    appliedSkill.current = homeSkillRequest
    setSkillDraft({ id: homeSkillRequest.skill.id })
    setMediaDraft((old) =>
      old ? { ...old, options: { ...old.options, skillStyleId: undefined } } : null,
    )
    setFollowupDraft(null)
    inputRef.current?.focus('current')
  }, [homeSkillRequest, visible, locked, skills])
  const selectMediaFollowup = async (
    request: AgentMediaRequest,
    mode: MediaFollowupMode,
    index: number,
  ) => {
    if (
      locked ||
      active ||
      request.sessionId !== sessionId ||
      !mediaFollowupModes(request).includes(mode)
    )
      return
    setFollowupDraft({ sessionId: request.sessionId, request, mode, index })
    setSkillDraft(null)
    submission.setText(mediaFollowupPrompt(mode, index))
    submission.setError('')
    inputRef.current?.focus()
  }
  const revise = (id: string) => compose(`请读取并修改当前会话草稿 ${id}，修改要求：`)
  const prepareContinuation = async (detail: AgentRunDetail) => {
    if (locked || active || detail.run.sessionId !== sessionId) return
    const sourceCanvas =
      detail.run.mediaOptions?.context?.canvasId ?? detail.run.mediaOptions?.canvas?.canvasId
    if (sourceCanvas && sourceCanvas !== persistence?.controller.canvasId) {
      submission.setError(agentMessages.workspace.resumeOriginalCanvas)
      return
    }
    try {
      const sourceSkill = skills.find((skill) => skill.id === detail.run.skillId)
      if (detail.run.skillId && sourceSkill?.revision !== detail.run.skillRevision)
        throw new Error(agentMessages.workspace.resumeOriginalSkill)
      if (detail.run.errorCode === 'agent_context_limit') {
        if (await navigateToSession(undefined, agentOriginalDraft(detail)))
          inputRef.current?.focus()
        return
      }
      const parts = agentRecoveryParts(detail)
      const sourceMessage = detail.messages.find((message) => message.role === 'user')
      setFollowupDraft(null)
      setSkillDraft({ sessionId, id: sourceSkill?.id ?? '' })
      setMediaDraft({ sessionId, options: agentRecoveryMedia(detail.run.mediaOptions) })
      submission.setParts(parts)
      if (Array.isArray(sourceMessage?.content.imageOrder))
        submission.setImageOrder(sourceMessage.content.imageOrder as string[])
      submission.setError('')
      inputRef.current?.focus()
    } catch (error) {
      submission.setError(
        error instanceof Error ? error.message : agentMessages.workspace.resumeFailed,
      )
    }
  }
  const reload = async () => {
    await Promise.all([
      data.session.refetch(),
      data.todos.refetch(),
      mediaRequests.refetch(),
      canvasOperations.refetch(),
      ...data.details.map((detail) => detail.refetch()),
    ])
  }
  async function resendOriginal(detail: AgentRunDetail) {
    const { run } = detail
    if (
      locked ||
      active ||
      !current ||
      current.scopeConflict ||
      run.sessionId !== verifiedSessionId ||
      !canResume ||
      rejectedRequest(detail)?.kind !== 'original'
    )
      return
    const sourceCanvas = run.mediaOptions?.context?.canvasId ?? run.mediaOptions?.canvas?.canvasId
    if (sourceCanvas !== canvasId) {
      submission.setError(agentMessages.workspace.resumeOriginalCanvas)
      return
    }
    const skill = skills.find((item) => item.id === run.skillId)
    if (run.skillId && (!skill || skill.revision !== run.skillRevision)) {
      submission.setError(agentMessages.workspace.resumeOriginalSkill)
      return
    }
    try {
      const draft = agentOriginalDraft(detail)
      const options = draft.mediaOptions
      if (
        !selectedModel ||
        selectedModel.id !== run.modelId ||
        selectedModel.revision !== run.modelRevision ||
        !mediaCatalog.isSuccess ||
        agentMediaSelectionChanged(options, mediaCatalog.data.models)
      ) {
        submission.setError(agentMessages.runRecovery.unavailable)
        return
      }
      await submitInput(
        {
          ...draft,
          requestId: crypto.randomUUID(),
          sessionId: run.sessionId,
          expectedRevision: current.revision,
          modelRevision: run.modelRevision,
          skillRevision: skill?.revision,
          mediaOptions: {
            ...options,
            permissionMode:
              mediaOptions.permissionMode === 'manual' ? 'manual' : options.permissionMode,
          },
        },
        undefined,
        refreshSession,
      )
    } catch (error) {
      submission.setError(
        error instanceof Error ? error.message : agentMessages.workspace.resumeFailed,
      )
    }
  }
  async function submitInput(
    input: AgentInput,
    importTitle?: string,
    onResent?: (run: AgentRun) => Promise<void>,
  ) {
    if (preparingLock.current) return
    preparingLock.current = true
    setPreparingCanvas(true)
    submission.setError('')
    const startProject = onStartProject && (home || importTitle !== undefined)
    try {
      if (startProject) {
        await onStartProject({ input, autoSubmit: home }, importTitle)
        return
      }
      if (prepareCanvas) {
        const options = input.mediaOptions ?? { permissionMode: 'manual' }
        input = { ...input, mediaOptions: { ...options, context: await prepareCanvas(options) } }
      }
      await submission.send(input, onResent)
    } catch (error) {
      submission.setError(
        error instanceof Error
          ? error.message
          : startProject
            ? agentMessages.workspace.createProjectFailed
            : agentMessages.workspace.prepareCanvasFailed,
      )
    } finally {
      preparingLock.current = false
      setPreparingCanvas(false)
    }
    // Re-read revisions after acceptance or a conflict.
    await Promise.all([
      data.catalog.refetch(),
      data.skills.refetch(),
      ...(sessionId ? [data.session.refetch()] : []),
    ])
  }
  async function send() {
    if (!canSend || !selectedModel) return
    if (new TextEncoder().encode(submission.text).byteLength > 32768) {
      submission.setError(agentMessages.workspace.inputTooLong)
      return
    }
    if (!home && budget.shortfall) {
      submission.setError('')
      setBlockedRequest(budget.requestId)
      void budget.refresh()
      return
    }
    if (budget.blocker) {
      clearShortfall()
      const limit = budget.blocker === 'limit'
      notifications.info(limit ? billing.insufficientLimit : billing.insufficientBalance, {
        id: 'agent-budget',
        action: {
          label: limit ? billing.adjustLimit : billing.wallet,
          onClick: () =>
            window.open(limit ? '/account#budget' : '/credits', '_blank', 'noreferrer'),
        },
      })
      void budget.refresh()
      return
    }
    setBlockedRequest(undefined)
    budget.next()
    meeting?.shoot(budget.requestId)
    await submitInput({
      ...(meeting && !followup ? { imageCrew: true } : {}),
      requestId: budget.requestId,
      budgetPreview: budget.preview,
      sessionId,
      expectedRevision: sessionId ? current!.revision : 0,
      modelId: selectedModel.id,
      modelRevision: selectedModel.revision,
      ...(selectedSkill && !followup
        ? { skillId: selectedSkill.id, skillRevision: selectedSkill.revision }
        : {}),
      text: submission.text,
      ...(submission.parts ? { parts: submission.parts } : {}),
      ...(submission.imageOrder ? { imageOrder: submission.imageOrder } : {}),
      mediaOptions: {
        ...(selectedSkill && !followup
          ? agentMediaPreferences(savedMediaOptions, mediaOptions)
          : mediaOptions),
        referenceImageId: undefined,
        canvas: undefined,
        context: undefined,
        followup: followup ? { requestId: followup.request.id, mode: followup.mode } : undefined,
        skillStyleId: followup || !selectedSkill ? undefined : mediaOptions.skillStyleId,
      },
    })
  }
  const submitProjectDraft = useEffectEvent(() => {
    if (projectStarted.current || !projectDraftKey || !projectInput) return
    projectStarted.current = true
    try {
      // Only the explicit action on the home page authorizes this submission.
      // A reload after this point uses the regular pending-receipt flow, or shows the draft.
      sessionStorage.setItem(
        projectDraftKey,
        JSON.stringify({ input: projectInput, autoSubmit: false }),
      )
    } catch {
      submission.setError(agentMessages.submission.storageUnreadable)
      return
    }
    if (
      submission.text !== projectInput.text ||
      submission.parts !== projectInput.parts ||
      submission.imageOrder !== projectInput.imageOrder ||
      draftModelId !== projectInput.modelId ||
      (skillDraft?.id || undefined) !== projectInput.skillId ||
      mediaDraft?.options !== projectInput.mediaOptions
    )
      return
    void submitInput(projectInput)
  })
  useEffect(() => {
    if (projectDraft?.autoSubmit && projectWritable && visible && !sessionId && !locked)
      submitProjectDraft()
  }, [projectDraft, projectWritable, visible, sessionId, locked])

  const importSource = onStartProject && !home ? data.details.at(-1)?.data : undefined
  async function startProjectFromConversation() {
    const message = importSource?.messages.find((item) => item.role === 'user')?.content
    const model = selectedModel ?? models[0]
    if (!message || !model || locked) return
    const parts = parseAgentParts(message.parts ?? [])
    const imageOrder = message.imageOrder
    if (!parts || (imageOrder !== undefined && !validAgentImageOrder(parts, imageOrder))) {
      submission.setError(agentMessages.workspace.importProjectFailed)
      return
    }
    const structured = parts.some((part) => part.type !== 'text')
    const text = structured
      ? renderAgentPrompt(parts, imageOrder as string[] | undefined)
      : publicText(message)
    if (!text.trim()) return
    const skill = skills.find((item) => item.id === importSource?.run.skillId)
    await submitInput(
      {
        requestId: crypto.randomUUID(),
        expectedRevision: 0,
        modelId: model.id,
        modelRevision: model.revision,
        text,
        ...(structured ? { parts, imageOrder: imageOrder as string[] | undefined } : {}),
        ...(skill ? { skillId: skill.id, skillRevision: skill.revision } : {}),
      },
      current?.title || text,
    )
  }
  async function stop() {
    if (!active || stopping || active.stopRequested) return
    setStopping(true)
    try {
      await stopAgentRun(active.id, canvasId)
      await reload()
      await mediaRequests.refetch()
    } catch (e) {
      submission.setError(e instanceof Error ? e.message : agentMessages.workspace.stopFailed)
    } finally {
      setStopping(false)
    }
  }
  const welcomeSkills = (
    <div className={cn(home ? 'flex flex-wrap justify-center gap-2' : 'space-y-1')}>
      {skills.slice(0, 4).map((skill) => (
        <Button
          key={skill.id}
          variant={home ? 'outline' : 'ghost'}
          size="sm"
          className={cn(
            'h-auto min-h-8 justify-between text-left',
            home ? 'gap-3 rounded-full px-4 py-2' : 'w-full px-2',
          )}
          disabled={locked}
          onClick={() => {
            clearShortfall()
            setFollowupDraft(null)
            setSkillId(skill.id)
            inputRef.current?.focus('current')
          }}
        >
          <span>{skill.name}</span>
          <ArrowRight className="size-3.5 shrink-0 text-soft" />
        </Button>
      ))}
    </div>
  )
  return (
    <MediaFollowupContext.Provider
      value={{
        disabled:
          !visible ||
          locked ||
          !!active ||
          !!readError ||
          mediaRequests.isError ||
          connection !== 'live',
        select: selectMediaFollowup,
      }}
    >
      <div
        className={cn(
          'relative isolate flex min-h-0 flex-1 flex-col overflow-hidden',
          home && 'flex-none',
        )}
      >
        {floating && visible && <AgentEntranceGlow key={userId} userId={userId} />}
        <div
          data-ogc-panel-grip
          className={cn(
            'mx-auto flex min-h-14 w-full max-w-[960px] shrink-0 touch-none items-center gap-1 px-4 py-2',
            home && 'hidden',
          )}
        >
          <TitleTag
            className={cn('min-w-0 flex-1 truncate px-1 text-sm font-medium', home && 'sr-only')}
          >
            {home
              ? agentMessages.workspace.creation
              : sessionId
                ? current?.title || agentMessages.workspace.conversation
                : agentMessages.workspace.newConversation}
          </TitleTag>
          {!home && visible && verifiedSessionId && studioRun?.sessionId === verifiedSessionId && (
            <StudioEntry
              key={JSON.stringify([userId, canvasId, verifiedSessionId])}
              run={studioRun}
              detail={studioDetail?.data}
              media={mediaRequests.data?.requests ?? []}
              stale={connection !== 'live' || !!studioDetail?.isError || mediaRequests.isError}
            />
          )}
          {importSource && (
            <Button
              variant="ghost"
              size="sm"
              title={agentMessages.workspace.importProjectDescription}
              disabled={locked || !!active || !models.length}
              onClick={() => void startProjectFromConversation()}
            >
              {agentMessages.workspace.startCreating}
            </Button>
          )}
          {!home && (
            <IconButton
              aria-label={agentMessages.workspace.createConversation}
              disabled={locked}
              onClick={() => void navigateToSession()}
            >
              <Plus />
            </IconButton>
          )}
          <AgentHistoryPopover
            history={data.sessions}
            sessionId={sessionId}
            disabled={locked}
            onSelect={navigateToSession}
          />
          {floating && (
            <IconButton aria-label={agentMessages.workspace.minimize} onClick={onMinimize}>
              <Minus />
            </IconButton>
          )}
        </div>
        <div
          className={cn(
            'mx-auto flex min-h-0 w-full max-w-[960px] flex-1 flex-col overflow-hidden',
            home && 'max-w-none',
          )}
        >
          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <MessageScroller
              key={sessionId ?? 'new'}
              label={agentMessages.workspace.conversationContent}
              navigation={sessionId ? 'rail' : undefined}
              navigationLabel={agentMessages.workspace.timeline}
              followOutput={!floating || !!sessionId}
              smooth={false}
              viewportProps={{ tabIndex: 0 }}
              className={cn('min-h-0 flex-1', !sessionId && !floating && 'flex-none')}
              viewportClassName={cn(
                floating ? 'px-4 pt-2 pb-4' : 'px-4 py-4 sm:px-6',
                !sessionId && !floating && 'touch-none p-0',
              )}
            >
              <div
                className={cn('mx-auto max-w-[860px]', !sessionId && 'flex min-h-full flex-col')}
              >
                {!sessionId && floating && (
                  <CanvasAgentWelcome
                    skill={initialSkill ? skillId : undefined}
                    name={greetingName}
                    disabled={locked}
                    onCompose={compose}
                  />
                )}
                {readError && (
                  <FormError>
                    {readError.message}{' '}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        void data.catalog.refetch()
                        void data.skills.refetch()
                        void mediaCatalog.refetch()
                        if (sessionId) void data.session.refetch()
                      }}
                    >
                      {agentMessages.workspace.reload}
                    </Button>
                  </FormError>
                )}
                {!readError &&
                  data.catalog.isSuccess &&
                  data.skills.isSuccess &&
                  (!sessionId || (data.session.isSuccess && !current?.scopeConflict)) &&
                  unavailable && (
                    <p role="status" className="mb-4 text-soft">
                      {!data.catalog.data.available
                        ? agentMessages.workspace.unavailable
                        : !selectedModel
                          ? sessionId
                            ? agentMessages.workspace.sessionModelUnavailable
                            : draftModelId
                              ? agentMessages.workspace.selectedModelUnavailable
                              : agentMessages.workspace.noModelAvailable
                          : agentMessages.workspace.skillUnavailable}
                    </p>
                  )}
                {sessionId && data.session.isPending && (
                  <p role="status">{agentMessages.workspace.loadingSession}</p>
                )}
                {verifiedSessionId && data.todos.isPending && (
                  <p role="status" className="mt-4 text-soft">
                    {agentMessages.workspace.loadingTasks}
                  </p>
                )}
                {verifiedSessionId && data.todos.isError && (
                  <FormError>
                    {agentMessages.workspace.loadTasksFailed}
                    <Button size="sm" variant="ghost" onClick={() => void data.todos.refetch()}>
                      {agentMessages.workspace.reloadTasks}
                    </Button>
                  </FormError>
                )}
                {mediaRequests.isError && (
                  <FormError>
                    {agentMessages.workspace.loadMediaFailed}
                    <Button size="sm" variant="ghost" onClick={() => void mediaRequests.refetch()}>
                      {agentMessages.workspace.reload}
                    </Button>
                  </FormError>
                )}
                {active && connection === 'reconnecting' && (
                  <p role="status" className="text-sm text-soft">
                    {agentMessages.workspace.reconnecting}
                  </p>
                )}
                {canvasOperations.isError && (
                  <FormError>{agentMessages.workspace.loadCanvasOperationsFailed}</FormError>
                )}
                <div className="min-w-0">
                  {(data.session.data?.runs.length ?? 0) > visibleTurns && (
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => setVisibleTurns((value) => value + 10)}
                    >
                      {agentMessages.workspace.showEarlierTurns}
                    </Button>
                  )}
                  <AgentTurns
                    details={data.details}
                    runs={data.runs}
                    userId={userId}
                    pinnedQuestionId={pendingQuestion?.id}
                    pinnedMediaStepId={approval[0]?.stepId}
                    disabled={locked || !!active || data.todos.isError || !!readError}
                    canResume={canResume}
                    stale={mediaRequests.isError || canvasOperations.isError}
                    media={mediaRequests.data?.requests ?? []}
                    operations={canvasOperations.data?.operations ?? []}
                    todosByRun={todoGroups.history}
                    resultNeedsCheck={
                      data.session.data?.runs.at(-1)?.recoveryAction === 'check_result'
                    }
                    onRevise={revise}
                    onCompose={compose}
                    onReload={() => void reload()}
                    onContinue={prepareContinuation}
                    onResend={resendOriginal}
                  />
                  {(sessionId || floating) && shortfallCard}
                </div>
              </div>
            </MessageScroller>
            <div
              className={cn(
                'shrink-0',
                floating ? 'px-3 pt-1 pb-3' : 'bg-background p-4',
                !sessionId &&
                  !floating &&
                  'mx-auto flex w-full max-w-[688px] flex-1 flex-col justify-center px-6 py-8 md:justify-start md:pt-[16vh]',
                home && 'max-w-none bg-transparent p-0 sm:p-0 md:p-0',
              )}
            >
              {!sessionId && !floating && !home && (
                <div
                  className={cn(
                    'mb-8 flex flex-col items-center gap-7',
                    home && 'flex-row justify-center gap-3',
                  )}
                >
                  <AgentOrb size={40} />
                  <h2 className="text-sm font-medium">
                    {home ? agentMessages.workspace.brand : agentMessages.workspace.startCreating}
                  </h2>
                </div>
              )}
              {!sessionId && !floating && shortfallCard}
              <div
                data-slot="agent-interaction-dock"
                className="mx-auto max-h-[50dvh] max-w-[860px] overflow-y-auto overscroll-contain"
              >
                {sessionId && todoGroups.current && (
                  <SessionTodos
                    key={sessionId}
                    list={todoGroups.current}
                    userId={userId}
                    disabled={locked || !!active || data.todos.isError || !!readError}
                    canContinue={canResume}
                    terminal={!active}
                    paused={
                      !active ||
                      active.status === 'waiting_input' ||
                      active.status === 'waiting_approval' ||
                      !!active.stopRequested
                    }
                    onCompose={compose}
                    onRevise={revise}
                  />
                )}
                {!!approval.length && (
                  <div data-slot="media-approval-dock">
                    <MediaEstimate requests={approval} user={userId} />
                    {approval.length > 1 ? (
                      <MediaBatchCard
                        key={approval[0].stepId}
                        requests={approval}
                        userId={userId}
                        preparation={approvalPreparation}
                        stale={
                          locked ||
                          !!readError ||
                          !!activeDetail?.isError ||
                          mediaRequests.isError ||
                          canvasOperations.isError ||
                          connection !== 'live'
                        }
                      />
                    ) : (
                      <MediaRequestCard
                        key={approval[0].id}
                        request={approval[0]}
                        userId={userId}
                        preparation={approvalPreparation}
                        stale={
                          locked ||
                          !!readError ||
                          !!activeDetail?.isError ||
                          mediaRequests.isError ||
                          canvasOperations.isError ||
                          connection !== 'live'
                        }
                      />
                    )}
                  </div>
                )}
              </div>
              {mediaChanged && mediaCatalog.isSuccess && (
                <FormError>{agentMessages.workspace.selectedModelsChanged}</FormError>
              )}
              {reasoningChanged && (
                <FormError>{agentMessages.workspace.reasoningUnavailable}</FormError>
              )}
              {submission.errorCode === 'agent_tool_schema_invalid' && (
                <div className="mx-auto mb-3 max-w-[860px]">
                  <RunIssueCard
                    title={agentMessages.submission.notStarted}
                    description={submission.error}
                  />
                </div>
              )}
              <AgentQuestionPopover
                className={home ? 'max-w-none' : undefined}
                visible={visible}
                interaction={pendingQuestion}
                userId={userId}
                stale={locked || !!readError || !!activeDetail?.isError || connection !== 'live'}
              >
                {(followup || pendingInput?.mediaOptions?.followup) && (
                  <div className="flex min-h-8 items-center gap-2 px-3 text-sm text-soft">
                    <span>
                      {
                        mediaFollowupLabels[
                          followup?.mode ?? pendingInput!.mediaOptions!.followup!.mode
                        ]
                      }
                      {followup ? agentMessages.workspace.followupIndex(followup.index) : ''}
                    </span>
                    <IconButton
                      aria-label={agentMessages.workspace.cancelFollowup}
                      className="size-8"
                      disabled={locked}
                      onClick={() => setFollowupDraft(null)}
                    >
                      <X className="size-3.5" />
                    </IconButton>
                  </div>
                )}
                {meeting && (
                  <ImageCrewLine
                    anchor={meeting.setAnchor}
                    media={mediaRequests.data?.requests ?? []}
                    operations={canvasOperations.data?.operations ?? []}
                    todos={todoGroups.current}
                    stale={
                      !!readError ||
                      !!activeDetail?.isError ||
                      mediaRequests.isError ||
                      canvasOperations.isError ||
                      connection !== 'live'
                    }
                    followup={!!followup}
                    detail={
                      meeting.requestId && activeDetail?.data?.run.requestId === meeting.requestId
                        ? activeDetail.data
                        : undefined
                    }
                  />
                )}
                <AgentPromptInput
                  submitLabel={meeting ? canvasMessages.crew.shoot : undefined}
                  home={home}
                  userId={userId}
                  supportsImages={selectedModel?.supportsImages}
                  maxImages={maxImages}
                  documentLimits={selectedModel?.documentLimits}
                  imageLimitMessage={imageLimitMessage}
                  imageOrder={submission.imageOrder}
                  onImageOrderChange={submission.setImageOrder}
                  ref={inputRef}
                  text={submission.text}
                  parts={submission.parts}
                  skill={selectedSkill}
                  onPartsChange={(parts) => {
                    clearShortfall()
                    submission.setParts(parts)
                  }}
                  onSkillChange={setSkillId}
                  onOpenSkills={
                    home || controlsDisabled ? undefined : () => setComposerMenu('skill')
                  }
                  onBusyChange={setUploadingAttachments}
                  disabled={locked}
                  submitDisabled={!canSend}
                  loading={!!active}
                  stopDisabled={stopping || !!active?.stopRequested}
                  onSubmit={() => send()}
                  placeholder={
                    home
                      ? agentMessages.workspace.homePlaceholder
                      : sessionId
                        ? agentMessages.workspace.sessionPlaceholder
                        : agentMessages.workspace.promptPlaceholder
                  }
                  onStop={stop}
                  leadingAction={
                    <PromptControls
                      chatModels={models}
                      open={composerMenu}
                      setOpen={setComposerMenu}
                      onSelectChatModel={selectChatModel}
                      home={home}
                      chatModelLocked={!!sessionId || !!pendingInput}
                      userId={userId}
                      skills={skills}
                      skillId={selectedSkill?.id ?? ''}
                      onSkillChange={setSkillId}
                      media={mediaOptions}
                      model={selectedModel}
                      onMediaChange={(options) =>
                        setMediaDraft({
                          sessionId,
                          options: agentMediaPreferences(savedMediaOptions, mediaOptions, options),
                        })
                      }
                      disabled={controlsDisabled}
                    />
                  }
                />
              </AgentQuestionPopover>
              {!sessionId && !floating && !home && <div className="mt-6">{welcomeSkills}</div>}
              {submission.error &&
                !(balanceRejected && !home) &&
                submission.errorCode !== 'agent_tool_schema_invalid' && (
                  <FormError>{submission.error}</FormError>
                )}
              {styleError && <FormError>{styleError}</FormError>}
              {submission.pending && !submission.busy && submission.ready && (
                <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
                  {submission.recovery && (
                    <span role="status" className="text-sm text-soft">
                      {submission.recovery === 'missing'
                        ? agentMessages.workspace.submissionUnknown
                        : agentMessages.workspace.submissionCheckUnavailable}
                    </span>
                  )}
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={homeReadOnly}
                    onClick={() => void submission.send(submission.pending!)}
                  >
                    {agentMessages.workspace.checkAndRetry}
                  </Button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </MediaFollowupContext.Provider>
  )
}
