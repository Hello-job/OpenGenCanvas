import { useEffect, useRef, useState } from 'react'
import { useStore } from 'zustand'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDraftRequest } from '@/types/script'
import type { AgentRun } from '@opengencanvas/client/types/agent'
import {
  getScriptModelCatalog,
  getAgentRequest,
  getAgentScriptPreview,
  submitAgentRun,
} from '@/pages/agent'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { scriptPromptBatchReview } from '@/pages/canvas/editor/script/prompt-batch'

export type ScriptPromptBatch = NonNullable<
  NonNullable<CanvasNode['data']['scriptView']>['promptBatch']
>
class Paused extends Error {}

// Only one script draft can be active per node. Save each result and its completion
// marker in one canvas transaction before starting the next paid submission.
export function useScriptPromptBatch(
  editor: CanvasEditor,
  nodeId: string,
  persistence?: CanvasSaveController,
) {
  const source = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId)),
    writable = useStore(editor.session, (s) => s.writable)
  const [hydration] = useState(() => editor.read().hydration),
    [running, setRunning] = useState(false),
    [error, setError] = useState('')
  const token = useRef(0),
    active = useRef(false),
    mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
      active.current = false
    }
  }, [])
  const current = () => {
    const state = editor.read(),
      node = state.nodes.find((n) => n.id === nodeId)
    if (!state.writable || state.hydration !== hydration || !node?.data.script)
      throw new Error('脚本已删除、重新载入或当前只读')
    return { node, doc: node.data.script, plan: node.data.scriptView?.promptBatch }
  }
  const check = (runToken: number) => {
    if (!mounted.current || !active.current || token.current !== runToken) throw new Paused()
    return current()
  }
  const writePlan = (plan: ScriptPromptBatch | undefined) => {
    const { node } = current()
    editor.commands.setScriptView(nodeId, {
      mode: 'script',
      hiddenColumns: [],
      filters: [],
      ...node.data.scriptView,
      promptBatch: plan,
    })
  }
  const updateChunk = (
    planId: string,
    requestId: string,
    patch: Partial<ScriptPromptBatch['chunks'][number]>,
  ) => {
    const { plan } = current()
    if (!plan || plan.id !== planId || !plan.chunks.some((c) => c.requestId === requestId))
      throw new Error('批次计划已改变')
    writePlan({
      ...plan,
      chunks: plan.chunks.map((c) => (c.requestId === requestId ? { ...c, ...patch } : c)),
    })
  }
  const fail = async (e: unknown) => {
    if (e instanceof Paused || !mounted.current) return
    if (e instanceof APIError && [409, 423].includes(e.status))
      await persistence?.rejectExternalWrite(e)
    setError(e instanceof Error ? e.message : '批次已暂停，请核对原请求')
  }
  const finish = (runToken: number) => {
    if (token.current !== runToken) return
    active.current = false
    if (mounted.current) setRunning(false)
  }
  const readRequest = async (requestId: string) => {
    const detail = await getAgentRequest(requestId)
    if (detail.run.requestId !== requestId || !detail.run.id) throw new Error('任务响应身份不匹配')
    editor.queryClient.setQueryData(['script-draft', requestId], detail)
    return detail.run
  }
  const execute = async (runToken: number) => {
    if (!persistence) throw new Error('保存服务不可用')
    // This also reconciles an unknown canvas apply/save receipt after refresh.
    await persistence.beforeOperation()
    let { plan } = check(runToken)
    if (!plan) throw new Error('没有可继续的提示词批次')
    const planId = plan.id
    for (;;) {
      const state = check(runToken)
      plan = state.plan
      if (!plan || plan.id !== planId) throw new Error('批次计划已改变')
      const chunk = plan.chunks.find((c) => c.status !== 'applied')
      if (!chunk) return
      if (chunk.shotIds.some((id) => !state.doc.shots.some((s) => s.id === id)))
        throw new Error('待处理镜头已删除，请移除计划后重新选择')
      let draft: ScriptDraftRequest | undefined = state.doc.draft
      if (
        draft &&
        (draft.requestId !== chunk.requestId ||
          draft.mode !== 'prompts' ||
          JSON.stringify(draft.shotIds) !== JSON.stringify(chunk.shotIds))
      )
        throw new Error('节点存在其他任务，请先核对当前草稿')
      if (!draft) {
        if (chunk.status !== 'pending') throw new Error('原任务草稿已移除，请核对后重新建立计划')
        draft = {
          protocolVersion: 2,
          requestId: chunk.requestId,
          modelId: plan.modelId,
          modelRevision: plan.modelRevision,
          text: '脚本任务：prompts',
          mode: 'prompts',
          shotIds: [...chunk.shotIds],
          baseRevision: state.doc.revision + 1,
        }
        editor.commands.setScript(nodeId, { ...state.doc, revision: draft.baseRevision, draft })
      }
      const context = await persistence.beforeOperation()
      const prepared = check(runToken)
      if (
        prepared.doc.draft?.requestId !== chunk.requestId ||
        prepared.doc.revision !== draft.baseRevision
      )
        throw new Error('脚本已有新编辑，批次已暂停')
      let run: AgentRun | undefined
      try {
        run = await readRequest(chunk.requestId)
      } catch (e) {
        check(runToken)
        if (!(e instanceof APIError) || e.status !== 404) {
          updateChunk(planId, chunk.requestId, { status: 'unknown', error: '读取原请求失败' })
          await persistence.flush()
          throw e
        }
      }
      check(runToken)
      if (!run) {
        // Only an explicit start/resume reaches this branch. Reuse the saved ID
        // and immutable draft for admission recovery; never invent a retry ID.
        try {
          run = await submitAgentRun({
            requestId: draft.requestId,
            modelId: draft.modelId,
            modelRevision: draft.modelRevision,
            text: '',
            expectedRevision: 0,
            script: {
              ...context,
              nodeId,
              scriptRevision: draft.baseRevision,
              mode: 'prompts',
              shotIds: draft.shotIds,
            },
          })
        } catch (e) {
          check(runToken)
          const rejected =
            e instanceof APIError && e.status >= 400 && e.status < 500 && e.status !== 408
          updateChunk(planId, chunk.requestId, {
            status: rejected ? 'failed' : 'unknown',
            error: rejected ? '请求未接受，请核对错误' : '请求结果未知，请继续核对原请求',
          })
          await persistence.flush()
          throw e
        }
      }
      check(runToken)
      if (!run.id || run.requestId !== draft.requestId)
        throw new Error('任务响应缺少原请求身份，批次已暂停')
      updateChunk(planId, chunk.requestId, {
        status: 'submitted',
        taskId: run.id,
        error: undefined,
      })
      await persistence.flush()
      for (;;) {
        check(runToken)
        if (run.status === 'succeeded') break
        if (run.status !== 'queued' && run.status !== 'running') {
          const failed = ['failed', 'cancelled', 'interrupted'].includes(run.status)
          updateChunk(planId, chunk.requestId, {
            status: failed ? 'failed' : 'unknown',
            error: failed
              ? '当前任务未完成，请核对后重新建立计划'
              : '当前任务需要核对，请在 Agent 中处理后继续',
          })
          await persistence.flush()
          throw new Error(
            failed ? '当前任务失败或已停止，后续批次未提交' : '当前任务需处理，后续批次已暂停',
          )
        }
        await new Promise<void>((resolve) => setTimeout(resolve, 1500))
        check(runToken)
        try {
          run = await readRequest(chunk.requestId)
        } catch (e) {
          check(runToken)
          updateChunk(planId, chunk.requestId, { status: 'unknown', error: '任务状态读取失败' })
          await persistence.flush()
          throw e
        }
      }
      check(runToken)
      const preview = await getAgentScriptPreview(chunk.requestId)
      const applyContext = await persistence.beforeOperation(),
        beforeApply = check(runToken)
      if (
        preview.requestId !== chunk.requestId ||
        beforeApply.doc.draft?.requestId !== chunk.requestId ||
        beforeApply.doc.revision !== draft.baseRevision ||
        beforeApply.plan?.id !== planId
      )
        throw new Error('脚本已有新编辑，结果未覆盖当前内容')
      const latest = beforeApply.plan
      const appliedPlan: ScriptPromptBatch = {
        ...latest,
        chunks: latest.chunks.map((c) =>
          c.requestId === chunk.requestId ? { ...c, status: 'applied', error: undefined } : c,
        ),
      }
      const saved = editor.snapshot().nodes.find((n) => n.id === nodeId)!
      // The server permits exactly this chunk completion transition alongside
      // the canonical result. A lost response is recovered by the save receipt.
      await persistence.applyAgentBatch({
        requestId: crypto.randomUUID(),
        baseRevision: applyContext.canvasRevision,
        sessionId: applyContext.sessionId,
        generation: applyContext.leaseGeneration,
        scriptApply: { nodeId, requestId: chunk.requestId },
        nodes: {
          create: [],
          delete: [],
          update: [
            {
              id: nodeId,
              changes: {
                data: {
                  ...saved.data,
                  script: preview.script,
                  scriptView: { ...saved.data.scriptView!, promptBatch: appliedPlan },
                },
              },
            },
          ],
        },
        edges: { create: [], update: [], delete: [] },
      })
      const completed = check(runToken)
      if (
        completed.plan?.id !== planId ||
        completed.plan.chunks.find((c) => c.requestId === chunk.requestId)?.status !== 'applied' ||
        completed.doc.draft?.requestId === chunk.requestId
      )
        throw new Error('结果保存尚未确认，后续批次未提交')
      await persistence.flush()
      const afterSave = check(runToken),
        needsReview = scriptPromptBatchReview(afterSave.doc, chunk.shotIds)
      if (needsReview.length) {
        const pending = afterSave.plan?.chunks.some((item) => item.status !== 'applied')
        throw new Error(
          `本批 ${needsReview.length}/${chunk.shotIds.length} 个镜头需核对，${pending ? '后续批次已暂停' : '未自动重试'}`,
        )
      }
    }
  }
  const start = async (shotIds: string[], selectedModelId?: string) => {
    if (active.current) return
    const runToken = ++token.current
    active.current = true
    setRunning(true)
    setError('')
    try {
      if (!persistence) throw new Error('保存服务不可用')
      await persistence.beforeOperation()
      const { doc, plan, node } = check(runToken)
      if (doc.draft) throw new Error('请先应用或移除当前 AI 草稿')
      if (plan?.chunks.some((c) => c.status !== 'applied'))
        throw new Error('请先继续或移除已有批次')
      if (
        !shotIds.length ||
        shotIds.length > 100 ||
        new Set(shotIds).size !== shotIds.length ||
        shotIds.some((id) => !doc.shots.some((s) => s.id === id && s.description.trim()))
      )
        throw new Error('请选择 1–100 个已填写画面的镜头')
      const catalog = await getScriptModelCatalog()
      const model =
        catalog.available &&
        (selectedModelId ? catalog.models.find((m) => m.id === selectedModelId) : catalog.models[0])
      if (!model) throw new Error('请选择后台启用的文本模型')
      const saved = node.data.scriptView?.generator
      if (
        saved?.textModelId === model.id &&
        saved.textModelRevision &&
        saved.textModelRevision !== model.revision
      )
        throw new Error('文本模型版本已变更，请重新选择模型')
      const after = check(runToken)
      if (after.doc !== doc) throw new Error('脚本已有新编辑，请重新确认')
      const chunks: ScriptPromptBatch['chunks'] = []
      for (let i = 0; i < shotIds.length; i += 20)
        chunks.push({
          requestId: crypto.randomUUID(),
          shotIds: shotIds.slice(i, i + 20),
          status: 'pending',
        })
      writePlan({
        id: crypto.randomUUID(),
        modelId: model.id,
        modelRevision: model.revision,
        shotIds: [...shotIds],
        chunks,
        createdAt: new Date().toISOString(),
      })
      await persistence.flush()
      await execute(runToken)
    } catch (e) {
      await fail(e)
    } finally {
      finish(runToken)
    }
  }
  const resume = async () => {
    if (active.current) return
    const runToken = ++token.current
    active.current = true
    setRunning(true)
    setError('')
    try {
      await execute(runToken)
    } catch (e) {
      await fail(e)
    } finally {
      finish(runToken)
    }
  }
  const pause = () => {
    token.current++
    active.current = false
    setRunning(false)
  }
  const discard = async () => {
    if (active.current) return
    const runToken = ++token.current
    active.current = true
    setRunning(true)
    setError('')
    try {
      if (!persistence) throw new Error('保存服务不可用')
      await persistence.beforeOperation()
      const before = check(runToken)
      if (before.doc.draft) {
        const requestId = before.doc.draft.requestId,
          chunk = before.plan?.chunks.find((c) => c.requestId === requestId)
        if (!chunk) throw new Error('存在其他任务，请先核对当前草稿')
        let terminal = false
        try {
          const run = await readRequest(requestId)
          terminal = ['succeeded', 'failed', 'cancelled', 'interrupted'].includes(run.status)
        } catch (e) {
          if (
            !(
              e instanceof APIError &&
              e.status === 404 &&
              chunk.status === 'failed' &&
              !chunk.taskId
            )
          )
            throw e
          terminal = true
        }
        const latest = check(runToken)
        if (!terminal) throw new Error('任务正在执行或结果未知，请先核对原请求')
        if (latest.doc.draft?.requestId !== requestId || latest.plan?.id !== before.plan?.id)
          throw new Error('批次或草稿已经改变')
        editor.commands.setScript(nodeId, {
          ...latest.doc,
          revision: latest.doc.revision + 1,
          draft: undefined,
        })
      }
      check(runToken)
      writePlan(undefined)
      await persistence.flush()
    } catch (e) {
      await fail(e)
    } finally {
      finish(runToken)
    }
  }
  return {
    plan: source?.data.scriptView?.promptBatch,
    running,
    writable,
    error,
    start,
    resume,
    pause,
    discard,
  }
}
export type ScriptPromptBatchController = ReturnType<typeof useScriptPromptBatch>
