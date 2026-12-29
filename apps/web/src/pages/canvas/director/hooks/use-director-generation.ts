import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'
import {
  getDirectorModelCatalog,
  getDirectorConversation,
  getAgentRequest,
  getAgentDirectorPreview,
  submitAgentRun,
  stopAgentRun,
  agentRunActive,
} from '@/pages/agent'
import {
  readDirectorDocument,
  resolveDirectorPanoramaConnection,
} from '@/pages/canvas/director/scene/document'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { DirectorConversationTurn, DirectorStoredDocument } from '@/types/director'

type OperationIssue = {
  requestId: string
  message: string
  kind: 'request' | 'conflict' | 'save' | 'output'
}
type Preview = { requestId: string; director: DirectorStoredDocument; expected: string }

export function useDirectorGeneration(
  editor: CanvasEditor,
  initialNode: CanvasNode,
  persistence: CanvasSaveController | undefined,
  enabled: boolean,
  onAccepted: () => void,
) {
  const nodeId = initialNode.id
  const [hydration] = useState(() => editor.read().hydration)
  const [busy, setBusy] = useState(false)
  const [sceneVersion, setSceneVersion] = useState(0)
  const [issue, setIssue] = useState<OperationIssue | null>(null)
  const [preview, setPreview] = useState<Preview | null>(null)
  const [selectedModelId, setSelectedModelId] = useState('')
  const [rejectedRequestId, setRejectedRequestId] = useState('')
  const [chatOpen, setChatOpen] = useState(false)
  // Empty selects the node's current conversation. A fresh draft has no server session until sent.
  const [selectedConversation, setSelectedConversation] = useState('')
  const [outputAttempt, setOutputAttempt] = useState(0)
  const [application, setApplication] = useState<{ requestId: string; saved: boolean } | null>(null)
  const gate = useRef(false)
  const attempted = useRef('')
  const draftSequence = useRef(0)
  const nodes = useStore(editor.document, (state) => state.nodes)
  const edges = useStore(editor.document, (state) => state.edges)
  const writable = useStore(editor.session, (state) => state.writable)
  const node = nodes.find((item) => item.id === nodeId) ?? initialNode
  const request = node.data.director?.generation
  const track =
    enabled ||
    request?.status === 'pending' ||
    !!request?.outputs?.some((output) => output.status === 'pending')
  const reference = resolveDirectorPanoramaConnection(nodeId, nodes, edges)
  const catalog = useQuery({
    queryKey: ['director-chat-models'],
    queryFn: getDirectorModelCatalog,
    enabled,
    retry: false,
  })
  const historyId = selectedConversation === 'new' ? '' : selectedConversation
  const conversation = useQuery({
    queryKey: ['director-conversation', persistence?.canvasId, nodeId, historyId],
    queryFn: async () => {
      if (!persistence) throw new Error('保存服务不可用')
      // A newly added node is visible before the debounced canvas save reaches
      // the server. Read its conversation only after the normal save acknowledges it.
      if (editor.read().writable && persistence.dirty) await persistence.flush()
      const state = editor.read()
      if (state.hydration !== hydration || !state.nodes.some((item) => item.id === nodeId))
        throw new Error('导演台已删除或重新载入')
      return getDirectorConversation(persistence.canvasId, nodeId, historyId)
    },
    enabled: track && !!persistence,
    retry: false,
    refetchInterval: (query) =>
      query.state.data?.turns.some((turn) => agentRunActive(turn.run)) ? 1200 : false,
  })
  const models = (catalog.data?.models ?? []).filter(
    (model) => !reference || (model.supportsImages && (model.maxImages ?? 0) >= 1),
  )
  const modelId = selectedModelId || request?.modelId || models[0]?.id || ''
  const model = models.find((item) => item.id === modelId)
  const detail = useQuery({
    queryKey: ['director-generation', request?.requestId],
    queryFn: () => getAgentRequest(request!.requestId),
    enabled: !!request && track,
    retry: false,
    refetchInterval: (query) =>
      query.state.data && agentRunActive(query.state.data.run) ? 1200 : false,
  })
  const viewingRequest =
    selectedConversation === '' ||
    (selectedConversation !== 'new' &&
      selectedConversation === (request?.conversationId ?? detail.data?.run.sessionId))
  const switchingToRequest =
    !selectedConversation &&
    request?.conversationId &&
    conversation.data?.sessionId &&
    request.conversationId !== conversation.data.sessionId
  const turns =
    selectedConversation === 'new' || switchingToRequest
      ? []
      : [...(conversation.data?.turns ?? [])]
  if (
    viewingRequest &&
    detail.data &&
    !turns.some((turn) => turn.run.requestId === detail.data!.run.requestId)
  ) {
    turns.push({
      ...detail.data,
      legacy: !request?.conversationId,
      resultReady: !request?.conversationId
        ? detail.data.run.status === 'succeeded'
        : detail.data.steps.some(
            (step) =>
              ['director_prepare_scene', 'director_apply'].includes(step.name) &&
              step.outcome === 'success',
          ),
    })
  } else if (viewingRequest && detail.data) {
    const index = turns.findIndex((turn) => turn.run.requestId === detail.data!.run.requestId)
    if (
      index >= 0 &&
      Date.parse(detail.data.run.updatedAt) > Date.parse(turns[index].run.updatedAt)
    ) {
      turns[index] = {
        ...turns[index],
        ...detail.data,
        resultReady:
          turns[index].resultReady ||
          detail.data.steps.some(
            (step) =>
              ['director_prepare_scene', 'director_apply'].includes(step.name) &&
              step.outcome === 'success',
          ),
      }
    }
  }
  turns.sort((a, b) => Date.parse(a.run.createdAt) - Date.parse(b.run.createdAt))
  const currentTurn = turns.find((turn) => turn.run.requestId === request?.requestId)
  const run = currentTurn?.run ?? detail.data?.run
  const activeTurn =
    turns.find((turn) => agentRunActive(turn.run)) ??
    (detail.data && agentRunActive(detail.data.run) ? detail.data : undefined)
  const running = !!activeTurn
  const pending = request?.status === 'pending'
  const unknownAdmission = pending && !run && rejectedRequestId !== request?.requestId
  const uncertain = run?.status === 'uncertain'
  const current = () => {
    const state = editor.read()
    const source = state.nodes.find((item) => item.id === nodeId)
    if (
      !state.writable ||
      state.hydration !== hydration ||
      source?.type !== 'director' ||
      !source.data.director
    )
      throw new Error('导演台已删除、重新载入或当前只读')
    return source
  }
  const fail = async (
    cause: unknown,
    requestId: string,
    kind: OperationIssue['kind'] = 'request',
  ) => {
    if (
      cause instanceof APIError &&
      // A stale read-only proposal is local to this run, not a rejected canvas save.
      kind !== 'conflict' &&
      ['canvas_revision_changed', 'canvas_read_only'].includes(cause.code)
    )
      await persistence?.rejectExternalWrite(cause)
    setIssue({
      requestId,
      message:
        kind === 'conflict' && cause instanceof APIError && cause.code === 'canvas_revision_changed'
          ? '当前场景已变化，生成结果已保留'
          : cause instanceof Error
            ? cause.message
            : '场景搭建失败',
      kind,
    })
    setChatOpen(true)
  }
  const signature = () => {
    const state = editor.read()
    return JSON.stringify(
      state.edges
        .filter((edge) => edge.target === nodeId && !edge.derived)
        .map((edge) => [
          edge.id,
          edge.source,
          state.nodes.find((source) => source.id === edge.source)?.data.result?.id,
        ]),
    )
  }
  const refresh = async () => {
    await Promise.all([conversation.refetch(), ...(request ? [detail.refetch()] : [])])
  }
  const flushResult = async (requestId: string) => {
    if (!persistence) throw new Error('保存服务不可用')
    setApplication({ requestId, saved: false })
    try {
      await persistence.flush()
      current()
      setApplication({ requestId, saved: true })
      setIssue(null)
    } catch (cause) {
      await fail(cause, requestId, 'save')
    }
  }
  const apply = async () => {
    if (gate.current) return
    gate.current = true
    setBusy(true)
    let requestId = request?.requestId ?? ''
    try {
      if (!persistence) throw new Error('保存服务不可用')
      const source = current()
      const doc = source.data.director!
      const generation = doc.generation
      if (!generation || generation.status !== 'pending') return
      requestId = generation.requestId
      if (!generation.conversationId && source.data.prompt.trim() !== generation.prompt)
        throw new Error('提示词已有修改，生成结果已保留')
      const expected = JSON.stringify(doc)
      const expectedReferences = signature()
      const result = await getAgentDirectorPreview(requestId)
      const latest = current()
      if (
        JSON.stringify(latest.data.director) !== expected ||
        signature() !== expectedReferences ||
        (!generation.conversationId && latest.data.prompt !== source.data.prompt)
      )
        throw new Error('当前场景已有修改，生成结果尚未应用')
      if (result.requestId !== requestId || !readDirectorDocument(result.director))
        throw new Error('生成的场景数据不合法')
      editor.commands.setDirector(nodeId, result.director)
      setSceneVersion((value) => value + 1)
      await flushResult(requestId)
    } catch (cause) {
      await fail(
        cause,
        requestId,
        cause instanceof APIError && cause.status === 409 ? 'conflict' : 'request',
      )
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const complete = useEffectEvent(() => void apply())
  useEffect(() => {
    if (
      busy ||
      !pending ||
      !writable ||
      run?.status !== 'succeeded' ||
      !currentTurn?.resultReady ||
      !request ||
      attempted.current === request.requestId
    )
      return
    attempted.current = request.requestId
    complete()
  }, [busy, pending, writable, run?.status, currentTurn?.resultReady, request])

  const submit = async (resume = false, retryTurn?: DirectorConversationTurn) => {
    if (gate.current) return
    gate.current = true
    setBusy(true)
    setChatOpen(true)
    let admitting = ''
    let taskId = request?.requestId ?? ''
    const sequence = draftSequence.current
    const originalDraft = editor.read().nodes.find((item) => item.id === nodeId)?.data.prompt
    try {
      if (!persistence) throw new Error('保存服务不可用')
      let source = current()
      let doc = source.data.director!
      if (!resume) {
        if (running || unknownAdmission || uncertain) throw new Error('请先核对当前任务状态')
        if (conversation.isError || !conversation.data)
          throw new Error('对话读取失败，请先重新读取')
        if (!catalog.data?.available || !model || catalog.isError)
          throw new Error(
            reference ? '请在后台启用支持图片的文本模型' : '请在后台启用可用的文本模型',
          )
        const retryMessage = retryTurn?.messages.find((message) => message.role === 'user')
        const prompt =
          retryTurn && typeof retryMessage?.content.text === 'string'
            ? retryMessage.content.text
            : source.data.prompt.trim()
        if (!prompt) throw new Error('请输入场景提示词')
        const timestamp = new Date().toISOString()
        const connected = resolveDirectorPanoramaConnection(
          nodeId,
          editor.read().nodes,
          editor.read().edges,
        )
        const { panoramaAssetId: _panorama, ...scene } = doc.project.scene
        doc = {
          ...doc,
          project: {
            ...doc.project,
            scene: { ...scene, ...(connected ? { panoramaAssetId: connected.assetId } : {}) },
          },
          updatedAt: timestamp,
          generation: {
            conversationId:
              selectedConversation === 'new'
                ? crypto.randomUUID()
                : historyId ||
                  conversation.data.sessionId ||
                  request?.conversationId ||
                  crypto.randomUUID(),
            requestId: crypto.randomUUID(),
            modelId: model.id,
            modelRevision: model.revision,
            prompt,
            status: 'pending',
            documentUpdatedAt: timestamp,
          },
        }
        editor.commands.setDirector(nodeId, doc)
        setSelectedConversation('')
      }
      const generation = doc.generation
      if (!generation || generation.status !== 'pending') throw new Error('没有可恢复的场景请求')
      taskId = generation.requestId
      setIssue(null)
      const { canvasId, canvasRevision, sessionId, leaseGeneration } =
        await persistence.beforeOperation()
      if (current().data.director?.generation?.requestId !== generation.requestId)
        throw new Error('场景请求已改变')
      admitting = taskId
      const accepted = await submitAgentRun({
        requestId: taskId,
        modelId: generation.modelId,
        modelRevision: generation.modelRevision,
        text: '',
        expectedRevision: 0,
        director: {
          canvasId,
          canvasRevision,
          sessionId,
          leaseGeneration,
          nodeId,
          documentUpdatedAt: generation.documentUpdatedAt,
        },
      })
      admitting = ''
      setRejectedRequestId('')
      current()
      if (current().data.director?.generation?.requestId !== taskId)
        throw new Error('场景请求已改变')
      if (draftSequence.current === sequence) {
        if (
          !retryTurn &&
          (current().data.prompt.trim() === generation.prompt ||
            (!resume && current().data.prompt === originalDraft))
        )
          editor.commands.edit(nodeId, '')
      }
      await editor.queryClient.fetchQuery({
        queryKey: ['director-generation', taskId],
        queryFn: () => getAgentRequest(taskId),
      })
      await editor.queryClient.invalidateQueries({
        queryKey: ['director-conversation', persistence.canvasId, nodeId],
      })
      if (accepted.requestId === taskId) onAccepted()
    } catch (cause) {
      if (
        admitting &&
        cause instanceof APIError &&
        cause.status >= 400 &&
        cause.status < 500 &&
        cause.status !== 408
      )
        setRejectedRequestId(admitting)
      if (cause instanceof APIError && cause.status === 409) await conversation.refetch()
      await fail(cause, taskId)
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const stop = async () => {
    if (gate.current || !activeTurn) return
    gate.current = true
    setBusy(true)
    try {
      current()
      await stopAgentRun(activeTurn.run.id)
      await refresh()
    } catch (cause) {
      await fail(cause, activeTurn.run.requestId)
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const inspect = async (turn: DirectorConversationTurn) => {
    if (gate.current) return
    gate.current = true
    setBusy(true)
    try {
      current()
      const expected = JSON.stringify(current().data.director) + signature()
      const result = await getAgentDirectorPreview(turn.run.requestId, true)
      current()
      if (!readDirectorDocument(result.director)) throw new Error('生成的场景数据不合法')
      setPreview({ ...result, expected })
    } catch (cause) {
      await fail(cause, turn.run.requestId, 'conflict')
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const confirmPreview = async () => {
    if (gate.current || !preview) return
    gate.current = true
    setBusy(true)
    try {
      if (JSON.stringify(current().data.director) + signature() !== preview.expected)
        throw new Error('场景再次发生修改，请重新预览后确认')
      editor.commands.setDirector(nodeId, preview.director)
      setSceneVersion((value) => value + 1)
      setPreview(null)
      await flushResult(preview.requestId)
    } catch (cause) {
      await fail(cause, preview.requestId, 'conflict')
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const retrySave = async () => {
    if (gate.current || (!application && !request)) return
    gate.current = true
    setBusy(true)
    try {
      current()
      await flushResult(application?.requestId ?? request!.requestId)
    } catch (cause) {
      await fail(cause, application?.requestId ?? request!.requestId, 'save')
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const keepCurrent = async (turn: DirectorConversationTurn) => {
    if (gate.current) return
    gate.current = true
    setBusy(true)
    try {
      const doc = current().data.director!
      if (doc.generation?.requestId !== turn.run.requestId || doc.generation.status !== 'pending')
        return
      editor.commands.setDirector(nodeId, {
        ...doc,
        updatedAt: new Date().toISOString(),
        generation: { ...doc.generation, status: 'dismissed' },
      })
      setPreview(null)
      await flushResult(turn.run.requestId)
    } catch (cause) {
      await fail(cause, turn.run.requestId, 'save')
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const setDraft = (value: string) => {
    draftSequence.current++
    editor.commands.edit(nodeId, value)
  }
  const dismissOutputs = async () => {
    if (gate.current) return
    gate.current = true
    setBusy(true)
    try {
      const source = current()
      const director = source.data.director!
      if (!director.generation?.outputs?.some((output) => output.status === 'pending')) return
      editor.commands.setDirector(nodeId, {
        ...director,
        generation: {
          ...director.generation,
          outputs: director.generation.outputs.map((output) =>
            output.status === 'pending' ? { ...output, status: 'dismissed' } : output,
          ),
        },
      })
      await flushResult(director.generation.requestId)
    } catch (cause) {
      await fail(cause, request?.requestId ?? '', 'save')
    } finally {
      gate.current = false
      setBusy(false)
    }
  }
  const canSwitchConversation =
    !busy &&
    !running &&
    !unknownAdmission &&
    !uncertain &&
    !(pending && run?.status === 'succeeded' && currentTurn?.resultReady) &&
    !request?.outputs?.some((item) => item.status === 'pending') &&
    issue?.kind !== 'save' &&
    !!conversation.data &&
    !conversation.isError
  return {
    node,
    busy,
    issue,
    error: issue?.message ?? '',
    pending,
    running,
    request,
    viewingRequest,
    canSwitchConversation,
    conversationChoice: selectedConversation,
    selectConversation: (value: string) => {
      if (!canSwitchConversation) return
      setSelectedConversation(value)
      setPreview(null)
      setIssue(null)
    },
    detail,
    conversation,
    turns,
    activeTurn,
    unknownAdmission,
    uncertain,
    catalog,
    models,
    modelId,
    reference,
    model,
    submit,
    apply,
    stop,
    refresh,
    inspect,
    preview,
    confirmPreview,
    keepCurrent,
    closePreview: () => setPreview(null),
    retrySave,
    application,
    saveConfirmed: !!persistence && !persistence.dirty,
    sceneVersion,
    chatOpen,
    setChatOpen,
    setDraft,
    outputAttempt,
    reportOutputError: (message: string, save = false) => {
      setIssue({ requestId: request?.requestId ?? '', message, kind: save ? 'save' : 'output' })
      setChatOpen(true)
    },
    retryOutputs: () => {
      setIssue(null)
      setOutputAttempt((value) => value + 1)
    },
    dismissOutputs,
    setModelId: setSelectedModelId,
    canSend:
      !busy &&
      !running &&
      !unknownAdmission &&
      !uncertain &&
      issue?.kind !== 'save' &&
      !request?.outputs?.some((output) => output.status === 'pending'),
  }
}
export type DirectorGenerationController = ReturnType<typeof useDirectorGeneration>
