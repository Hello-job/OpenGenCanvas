import { useState } from 'react'
import { useAppConfirmation } from '@opengencanvas/ui/hooks/use-app-confirmation'
import { useQuery } from '@tanstack/react-query'
import {
  getScriptModelCatalog,
  getAgentRequest,
  getAgentArtifact,
  getAgentScriptPreview,
  submitAgentRun,
  stopAgentRun,
  publicText,
  savedArtifacts,
  agentRunActive,
} from '@/pages/agent'
import { parseScriptOperation } from '@/pages/canvas/editor/script/ai'
import { bindScriptMedia } from '@/pages/canvas/editor/script/document'
import { scriptInputSubmission, scriptModelsForInput } from '@/pages/canvas/editor/script/inputs'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { ScriptDocument, ScriptDraftRequest, ScriptAIMode } from '@/types/script'

export function useScriptDraft(
  editor: CanvasEditor,
  nodeId: string,
  doc: ScriptDocument,
  persistence?: CanvasSaveController,
) {
  const confirmAction = useAppConfirmation()
  const [busy, setBusy] = useState(false)
  const [hydration] = useState(() => editor.read().hydration)
  const [error, setError] = useState('')
  const [rejectedRequestId, setRejectedRequestId] = useState('')
  const [preview, setPreview] = useState<{ requestId: string; script: ScriptDocument } | null>(null)
  const catalogQuery = useQuery({
    queryKey: ['script-chat-models'],
    queryFn: getScriptModelCatalog,
    retry: false,
  })
  const input = scriptInputSubmission(editor.read(), nodeId)
  const catalog = {
    ...catalogQuery,
    data: catalogQuery.data && {
      ...catalogQuery.data,
      models: scriptModelsForInput(
        catalogQuery.data.models,
        input.imageCount,
        input.videoCount,
        input.videoUnderstanding,
      ),
    },
  }
  const request = doc.draft
  const detail = useQuery({
    queryKey: ['script-draft', request?.requestId],
    queryFn: () => getAgentRequest(request!.requestId),
    enabled: !!request,
    retry: false,
    refetchInterval: (q) => (q.state.data && agentRunActive(q.state.data.run) ? 1500 : false),
  })
  const current = () => {
    const state = editor.read(),
      node = state.nodes.find((n) => n.id === nodeId)
    if (!state.writable || !node?.data.script || state.hydration !== hydration)
      throw new Error('脚本已删除、重新载入或画布只读')
    return node.data.script
  }
  const submit = async (
    resume: boolean,
    mode: ScriptAIMode = 'full',
    shotIds: string[] = [],
    selectedModelId?: string,
  ) => {
    if (busy) return
    setBusy(true)
    setError('')
    let admitting = ''
    try {
      if (!persistence) throw new Error('保存服务不可用')
      let script = current(),
        draft: ScriptDraftRequest | undefined = script.draft
      if (!resume) {
        if (draft) throw new Error('请先应用或移除上次 AI 草稿')
        if (catalog.isError) throw new Error('文本模型读取失败，请重试读取')
        const model =
          catalog.data?.available &&
          (selectedModelId
            ? catalog.data.models.find((item) => item.id === selectedModelId)
            : catalog.data.models[0])
        if (!model)
          throw new Error(
            input.videoCount && input.videoUnderstanding === 'native'
              ? '请选择已启用原生视频理解的 Gemini 模型'
              : input.imageCount
                ? '请选择支持当前参考画面数量的视觉脚本模型'
                : '请先在后台启用可用的文本模型',
          )
        const savedModel = editor.read().nodes.find((n) => n.id === nodeId)?.data
          .scriptView?.generator
        if (
          savedModel?.textModelId === model.id &&
          savedModel.textModelRevision &&
          savedModel.textModelRevision !== model.revision
        )
          throw new Error('文本模型版本已变更，请重新选择模型后生成')

        if (mode === 'full') {
          const input = scriptInputSubmission(editor.read(), nodeId)
          if (!input.canSubmit) throw new Error(input.reason)
        }
        draft = {
          requestId: crypto.randomUUID(),
          modelId: model.id,
          modelRevision: model.revision,
          text: `脚本任务：${mode}`,
          protocolVersion: 2,
          ...(input.videoCount && mode === 'full'
            ? { videoUnderstanding: input.videoUnderstanding }
            : {}),
          baseRevision: script.revision + 1,
          mode,
          ...(mode === 'prompts' ? { shotIds: [...shotIds] } : {}),
        }
        script = { ...script, revision: script.revision + 1, draft }
        editor.commands.setScript(nodeId, script)
      }
      if (!draft) throw new Error('没有可恢复的 AI 请求')
      const context = await persistence.beforeOperation()
      if (current().draft?.requestId !== draft.requestId) throw new Error('AI 请求已改变')
      admitting = draft.requestId
      await submitAgentRun(
        draft.protocolVersion === 2
          ? {
              requestId: draft.requestId,
              modelId: draft.modelId,
              modelRevision: draft.modelRevision,
              text: '',
              expectedRevision: 0,
              script: {
                ...context,
                ...(draft.videoUnderstanding
                  ? { videoUnderstanding: draft.videoUnderstanding }
                  : {}),
                nodeId,
                scriptRevision: draft.baseRevision,
                mode: draft.mode ?? 'full',
                ...(draft.mode === 'prompts' ? { shotIds: draft.shotIds } : {}),
              },
            }
          : {
              requestId: draft.requestId,
              modelId: draft.modelId,
              modelRevision: draft.modelRevision,
              text: draft.text,
              expectedRevision: 0,
              mediaOptions: { permissionMode: 'manual', imageModels: [], videoModels: [] },
            },
      )
      admitting = ''
      setRejectedRequestId('')
      const accepted = draft
      await editor.queryClient.fetchQuery({
        queryKey: ['script-draft', accepted.requestId],
        queryFn: () => getAgentRequest(accepted.requestId),
      })
    } catch (e) {
      if (
        admitting &&
        e instanceof APIError &&
        e.status >= 400 &&
        e.status < 500 &&
        e.status !== 408
      )
        setRejectedRequestId(admitting)
      if (e instanceof APIError && ['canvas_revision_changed', 'canvas_read_only'].includes(e.code))
        await persistence?.rejectExternalWrite(e)
      setError(e instanceof Error ? e.message : 'AI 编写失败')
    } finally {
      setBusy(false)
    }
  }
  const loadPreview = async () => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const script = current(),
        result = detail.data
      if (
        !result ||
        result.run.status !== 'succeeded' ||
        result.run.requestId !== script.draft?.requestId
      )
        throw new Error('AI 草稿尚未完成')
      if (script.draft?.protocolVersion === 2) {
        const validated = await getAgentScriptPreview(script.draft.requestId)
        if (current().draft?.requestId !== validated.requestId) throw new Error('AI 请求已改变')
        setPreview(validated)
        return validated
      }
      let parsed: ScriptDocument | undefined
      for (const message of [...result.messages].reverse()) {
        if (message.role !== 'assistant') continue
        try {
          parsed = parseScriptOperation(publicText(message.content), script, script.draft!)
          break
        } catch {
          /* Try the saved artifact if the final reply links to it. */
        }
      }
      if (!parsed) {
        for (const id of savedArtifacts(result).reverse()) {
          const artifact = await getAgentArtifact(id)
          try {
            parsed = parseScriptOperation(artifact.content, script, script.draft!)
            break
          } catch {
            /* A run can save several creative artifacts. */
          }
        }
      }
      if (!parsed) throw new Error('AI 未返回有效的脚本 JSON，请在 Agent 中查看原始草稿')
      if (current().draft?.requestId !== result.run.requestId) throw new Error('AI 请求已改变')
      const validated = { requestId: result.run.requestId, script: parsed }
      setPreview(validated)
      return validated
    } catch (e) {
      setError(e instanceof Error ? e.message : '读取 AI 草稿失败')
    } finally {
      setBusy(false)
    }
  }
  const apply = async (result?: { requestId: string; script: ScriptDocument }) => {
    if (busy) return
    setBusy(true)
    try {
      const script = current()
      const proposed = result ?? preview
      if (!proposed || proposed.requestId !== script.draft?.requestId) throw new Error('草稿已失效')
      if (script.revision !== script.draft.baseRevision)
        throw new Error('脚本已有新编辑，不能覆盖；请保留当前内容并重新编写')
      if (script.draft.protocolVersion === 2) {
        if (!persistence) throw new Error('保存服务不可用')
        const context = await persistence.beforeOperation()
        if (
          current().draft?.requestId !== proposed.requestId ||
          current().revision !== script.draft.baseRevision
        )
          throw new Error('脚本已有新编辑，AI 草稿不能覆盖')
        const savedNode = editor.snapshot().nodes.find((n) => n.id === nodeId)
        if (!savedNode) throw new Error('脚本已删除')
        await persistence.applyAgentBatch({
          requestId: crypto.randomUUID(),
          baseRevision: context.canvasRevision,
          sessionId: context.sessionId,
          generation: context.leaseGeneration,
          scriptApply: { nodeId, requestId: proposed.requestId },
          nodes: {
            create: [],
            update: [
              { id: nodeId, changes: { data: { ...savedNode.data, script: proposed.script } } },
            ],
            delete: [],
          },
          edges: { create: [], update: [], delete: [] },
        })
        setPreview(null)
        setError('')
        return
      }
      const state = editor.read()
      const bound = bindScriptMedia(
        proposed.script,
        state.nodes,
        state.nodes.find((n) => n.id === nodeId)?.data.scriptAssets,
        script.draft.mode === 'prompts' ? script.draft.shotIds : [],
      )
      editor.commands.setScript(nodeId, {
        ...bound,
        brief: script.brief,
        revision: script.revision + 1,
        draft: undefined,
      })
      setPreview(null)
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '应用失败')
    } finally {
      setBusy(false)
    }
  }
  const clear = async (confirmedRequestId?: string) => {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const script = current()
      if (confirmedRequestId && script.draft?.requestId !== confirmedRequestId)
        throw new Error('草稿已更新，请重新确认')
      let result = detail.data?.run
      // Unknown admission must be reconciled before abandoning its persistent request ID.
      if (!result) {
        if (!script.draft || rejectedRequestId !== script.draft.requestId)
          throw new Error('请先恢复原请求并核对任务状态')
        try {
          result = (await getAgentRequest(script.draft.requestId)).run
        } catch (e) {
          if (!(e instanceof APIError) || e.status !== 404) throw e
        }
      }
      if (result && agentRunActive(result)) await stopAgentRun(result.id)
      const latest = current()
      if (latest.draft?.requestId !== script.draft?.requestId)
        throw new Error('草稿已更新，请重新确认')
      editor.commands.setScript(nodeId, {
        ...latest,
        draft: undefined,
        revision: latest.revision + 1,
      })
      setPreview(null)
      setRejectedRequestId('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '停止失败')
    } finally {
      setBusy(false)
    }
  }
  const requestClear = async () => {
    if (busy || !request) return
    const run = detail.data?.run
    const stopping = run && agentRunActive(run)
    if (
      await confirmAction({
        title: stopping ? '停止当前脚本任务？' : '移除脚本草稿？',
        cancelLabel: stopping ? '继续生成' : '取消',
        confirmLabel: stopping ? '确认停止' : '移除草稿',
        destructive: true,
      })
    )
      await clear(request.requestId)
  }
  return {
    catalog,
    detail,
    busy,
    error,
    preview,
    submit,
    loadPreview,
    apply,
    clear,
    requestClear,
    rejected: !!request && request.requestId === rejectedRequestId,
  }
}
