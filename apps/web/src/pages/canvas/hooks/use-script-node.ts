import { useContext, useEffect, useEffectEvent, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { useScriptPromptBatch } from '@/pages/canvas/hooks/use-script-prompt-batch'
import { useScriptDraft } from '@/pages/canvas/hooks/use-script-draft'
import { filterScriptShots, type ScriptTableView } from '@/pages/canvas/editor/script/table-view'
import { changeScript, scriptCSV } from '@/pages/canvas/editor/script/document'
import { scriptOutputGraph, prepareScriptAssets } from '@/pages/canvas/editor/script/outputs'
import { imageInput, isActiveTask } from '@/pages/canvas/editor/image/generation'
import { selectModel, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ScriptDocument } from '@/types/script'
import { reconcileScriptMediaVersions } from '@/pages/canvas/editor/script/versions'
import {
  scriptOutputEligibility,
  compatibleScriptOutputModels,
} from '@/pages/canvas/editor/script/output-options'
import { APIError } from '@opengencanvas/client/services/api/auth'
import {
  createScriptInputTemplate,
  scriptInputSubmission,
  scriptInputMention,
  type ScriptInputTemplate,
  type ScriptInputReference,
} from '@/pages/canvas/editor/script/inputs'

export type ScriptPanel = 'script' | 'image' | 'video' | 'assets' | null
export function useScriptNode(initialNode: CanvasNode) {
  const nodeId = initialNode.id
  const editor = useCanvasEditor()
  const node = useStore(editor.document, (s) => s.nodes.find((n) => n.id === nodeId)) ?? initialNode
  const nodes = useStore(editor.document, (s) => s.nodes)
  const edges = useStore(editor.document, (s) => s.edges)
  const inputDocument = { nodes, edges }
  const inputState = scriptInputSubmission(inputDocument, nodeId)
  const writable = useStore(editor.session, (s) => s.writable)
  const persistence = useContext(PersistenceContext)
  const execution = useContext(ImageGenerationContext)
  const { catalog, catalogStatus } = useCanvasModels(editor)
  const promptBatch = useScriptPromptBatch(editor, nodeId, persistence?.controller)
  const doc = node.data.script!
  const ai = useScriptDraft(editor, nodeId, doc, persistence?.controller)
  const [panel, setPanel] = useState<ScriptPanel>(null)
  const [createdGroupId, setCreatedGroupId] = useState<string | null>(null)
  const [workspace, setWorkspace] = useState<'shots' | 'assets' | 'prompts' | null>(null)
  const tableView = node.data.scriptView ?? {
    mode: 'script' as const,
    hiddenColumns: [],
    filters: [],
  }
  const view = tableView.mode
  const setView = (mode: 'script' | 'creative') => updateView({ mode })
  const setTableView = (value: ScriptTableView) => updateView(value)
  const visibleShots = filterScriptShots(doc, tableView)
  const [shotIds, setShotIds] = useState<string[]>(doc.shots.map((s) => s.id))
  const [assetIds, setAssetIds] = useState<string[]>(doc.assets.map((a) => a.id))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [needsSave, setNeedsSave] = useState(false)
  const generator = tableView.generator ?? {}
  const imageSettings = generator.image
  const videoSettings = generator.video
  const style = generator.style ?? doc.style
  const textModel = generator.textModelId ?? ''
  const durations = generator.durations ?? {}
  const imageVersionIds = generator.imageVersionIds ?? {}
  const [hydration] = useState(() => editor.read().hydration)
  const applied = useRef(new Set<string>())
  const locked = busy || ai.busy || promptBatch.running || !writable || needsSave
  const current = () => {
    const state = editor.read(),
      source = state.nodes.find((n) => n.id === nodeId)
    if (!state.writable || state.hydration !== hydration || !source?.data.script)
      throw new Error('脚本已删除、重新载入或当前只读')
    return source
  }
  const fail = (e: unknown) => {
    if (e instanceof APIError && [409, 423].includes(e.status))
      void persistence?.controller.rejectExternalWrite(e)
    setError(e instanceof Error ? e.message : '操作失败，草稿已保留')
  }
  const updateView = (patch: Partial<NonNullable<CanvasNode['data']['scriptView']>>) => {
    try {
      const source = current()
      editor.commands.setScriptView(nodeId, {
        mode: 'script',
        hiddenColumns: [],
        filters: [],
        ...source.data.scriptView,
        ...patch,
      })
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }
  const setGenerator = (patch: Partial<NonNullable<typeof tableView.generator>>) => {
    try {
      const source = current()
      const next = { ...source.data.scriptView?.generator, ...patch }
      const ids = new Set(source.data.script!.shots.map((shot) => shot.id))
      if (next.durations)
        next.durations = Object.fromEntries(
          Object.entries(next.durations).filter(([id]) => ids.has(id)),
        )
      if (next.imageVersionIds)
        next.imageVersionIds = Object.fromEntries(
          Object.entries(next.imageVersionIds).filter(([id]) => ids.has(id)),
        )
      return updateView({ generator: next })
    } catch (e) {
      fail(e)
      return false
    }
  }
  const setImageSettings = (value: GenerationSettings) => setGenerator({ image: value })
  const setVideoSettings = (value: GenerationSettings) => setGenerator({ video: value })
  const setStyle = (value: string) => setGenerator({ style: value })
  const setTextModel = (value: string) =>
    setGenerator({
      textModelId: value,
      textModelRevision: ai.catalog.data?.models.find((m) => m.id === value)?.revision,
    })
  const reconcile = useEffectEvent(() => {
    if (!writable || busy || needsSave || editor.read().hydration !== hydration) return
    try {
      const source = current()
      const next = reconcileScriptMediaVersions(source, editor.read().nodes)
      if (next) editor.commands.setScriptView(nodeId, next)
    } catch (e) {
      fail(e)
    }
  })
  useEffect(() => {
    reconcile()
  }, [nodes, writable, busy, needsSave, hydration])
  const update = (value: ScriptDocument) => {
    try {
      current()
      editor.commands.setScript(nodeId, value)
      setError('')
      setNotice('')
      return true
    } catch (e) {
      fail(e)
      return false
    }
  }
  const complete = async () => {
    if (
      doc.draft &&
      promptBatch.plan?.chunks.some((chunk) => chunk.requestId === doc.draft!.requestId)
    ) {
      await promptBatch.resume()
      return
    }
    const result = await ai.loadPreview()
    if (result) await ai.apply(result)
  }
  const completeFromEffect = useEffectEvent(complete)
  const requestId = doc.draft?.requestId,
    runStatus = ai.detail.data?.run.status
  const managedBatchRequest =
    !!requestId && !!promptBatch.plan?.chunks.some((chunk) => chunk.requestId === requestId)
  useEffect(() => {
    if (
      !requestId ||
      managedBatchRequest ||
      runStatus !== 'succeeded' ||
      ai.busy ||
      !writable ||
      doc.revision !== doc.draft?.baseRevision ||
      applied.current.has(requestId)
    )
      return
    applied.current.add(requestId)
    void completeFromEffect()
  }, [
    requestId,
    runStatus,
    writable,
    doc.revision,
    doc.draft?.baseRevision,
    ai.busy,
    managedBatchRequest,
  ])
  const openPanel = (value: ScriptPanel) => {
    if (locked) return
    setError('')
    setNotice('')
    setCreatedGroupId(null)
    if (value === 'image' || value === 'video') setShotIds(visibleShots.map((s) => s.id))
    if (value === 'assets') setAssetIds(doc.assets.filter((a) => !a.assetId).map((a) => a.id))
    setPanel(value)
  }
  const optionsFor = () => ({
    shotIds: shotIds.filter((id) => visibleShots.some((s) => s.id === id)),
    durations,
    imageVersionIds,
    style,
  })
  const modelsFor = (kind: 'image' | 'video') =>
    compatibleScriptOutputModels(node, inputDocument, kind, catalog, {
      ...optionsFor(),
      promptMode: 'structured',
    })
  const settingsFor = (kind: 'image' | 'video') => {
    const saved = kind === 'image' ? imageSettings : videoSettings
    return saved ?? (modelsFor(kind)[0] ? selectModel(undefined, modelsFor(kind)[0]!) : undefined)
  }
  const save = async () => {
    if (!persistence) throw new Error('保存服务不可用')
    await persistence.controller.flush()
    setNeedsSave(false)
  }
  const output = async (
    kind: 'assets' | 'image' | 'video',
    generate: boolean,
    promptMode: 'structured' | 'composed' = 'structured',
  ) => {
    if (locked) return
    setBusy(true)
    setError('')
    setNotice('')
    let inserted = false,
      saved = false
    try {
      if (!persistence) throw new Error('保存服务不可用')
      const fingerprint = () => {
        const source = current(),
          state = editor.read()
        const settings = settingsFor(kind === 'video' ? 'video' : 'image')
        const model = catalog.find((m) => m.id === settings?.modelId)
        return JSON.stringify([
          source.data.script,
          source.data.scriptView?.generator,
          source.data.scriptView?.filters,
          shotIds,
          assetIds,
          kind === 'assets'
            ? state.nodes
                .filter((n) => source.data.script!.assets.some((a) => a.imageNodeId === n.id))
                .map((n) => [n.id, n.data.result?.id])
            : scriptOutputEligibility(source, state, kind, model, {
                ...optionsFor(),
                settings,
                promptMode,
              }),
          state.catalog.map((m) => [m.id, m.revision, m.canGenerate]),
        ])
      }
      const frozen = fingerprint()
      await persistence.controller.beforeOperation()
      if (fingerprint() !== frozen) throw new Error('输入或模型已改变，请重新核对输出选项')
      const source = current(),
        state = editor.read()
      const settings = settingsFor(kind === 'video' ? 'video' : 'image')
      const model = catalog.find((m) => m.id === settings?.modelId)
      if (kind !== 'assets') {
        const check = scriptOutputEligibility(source, state, kind, model, {
          ...optionsFor(),
          promptMode,
          settings,
        })
        if (check.errors.length) throw new Error(check.errors.join('；'))
      }
      if (generate && (!execution || !model?.canGenerate)) throw new Error('请选择可生成的模型')
      const selected =
        kind === 'assets'
          ? assetIds.filter((id) => source.data.script!.assets.some((a) => a.id === id))
          : shotIds.filter((id) =>
              filterScriptShots(source.data.script!, tableView).some((s) => s.id === id),
            )
      if (!selected.length) throw new Error(kind === 'assets' ? '请选择资产' : '请选择镜头')
      const runtime = editor.images.read()
      const skipNodeIds = state.nodes
        .filter((n) => {
          const taskId = runtime.nodeTasks[n.id],
            task = taskId ? runtime.tasks[taskId] : undefined
          return (
            runtime.submissions[n.id]?.pending ||
            runtime.submissions[n.id]?.retryable ||
            isActiveTask(task) ||
            task?.status === 'uncertain' ||
            (!!taskId && !task)
          )
        })
        .map((n) => n.id)
      const prepared =
        kind === 'assets'
          ? prepareScriptAssets(source, state.nodes, model, catalog, {
              assetIds: selected,
              settings,
              style,
              grouped: true,
              skipNodeIds,
            })
          : {
              ...scriptOutputGraph(source, state, kind, model, catalog, {
                shotIds: selected,
                settings,
                style,
                grouped: true,
                promptMode,
                durations,
                imageVersionIds,
              }),
              script: source.data.script!,
            }
      const graph = prepared.graph,
        ids = prepared.outputs
      const combined = {
        nodes: [...state.nodes, ...graph.nodes],
        edges: [...state.edges, ...graph.edges],
      }
      if (generate) for (const id of ids) imageInput(combined, catalog, id)
      editor.commands.setScript(nodeId, prepared.script, graph, prepared.scriptView)
      inserted = true
      await save()
      saved = true
      if (generate)
        for (const id of ids) {
          current()
          await execution!.submit(id)
        }
      const failures = generate
        ? ids.filter((id) => editor.images.read().submissions[id]?.error).length
        : 0
      setNotice(
        `${generate ? '已提交' : '已创建'} ${ids.length} 个${kind === 'video' ? '视频' : '图片'}${failures ? `，${failures} 项需在节点中核对原请求` : ''}`,
      )
      setPanel(null)
      setCreatedGroupId(prepared.groupId ?? null)
      if (prepared.groupId) editor.commands.select(prepared.groupId)
    } catch (e) {
      if (inserted && !saved) setNeedsSave(true)
      fail(e)
    } finally {
      setBusy(false)
    }
  }
  const download = () => {
    const url = URL.createObjectURL(new Blob([scriptCSV(doc)], { type: 'text/csv;charset=utf-8' }))
    const a = document.createElement('a')
    a.href = url
    a.download = `${node.name.replace(/[\\/:*?"<>|]/g, '_')}.csv`
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  }
  const inputCommand = (command: () => void) => {
    if (locked) return
    try {
      current()
      command()
      setError('')
    } catch (e) {
      fail(e)
    }
  }
  const createTemplate = (kind: ScriptInputTemplate) =>
    inputCommand(() => {
      if (current().data.script?.draft) throw new Error('请先核对当前任务')
      const prepared = createScriptInputTemplate(editor.read(), nodeId, kind)
      editor.commands.setScript(nodeId, prepared.script, prepared.graph)
      editor.commands.select(nodeId)
      openPanel('script')
    })
  return {
    editor,
    node,
    nodes,
    inputDocument,
    inputState,
    createTemplate,
    addInput: (id: string) => inputCommand(() => editor.commands.connect(id, nodeId)),
    removeInput: (id: string) => inputCommand(() => editor.commands.removeEdges([id])),
    reorderInputs: (ids: string[]) =>
      inputCommand(() => editor.commands.reorderReferences(nodeId, ids)),
    mentionInput: (reference: ScriptInputReference, selection?: { start: number; end: number }) =>
      inputCommand(() => {
        const doc = current().data.script!
        update(
          changeScript(doc, {
            ...doc,
            brief: `${doc.brief.slice(0, selection?.start ?? doc.brief.length)}${scriptInputMention(reference)}${doc.brief.slice(selection?.end ?? doc.brief.length)}`,
          }),
        )
      }),
    doc,
    writable,
    persistence,
    ai: {
      ...ai,
      submit: async (...args: Parameters<typeof ai.submit>) => {
        if (!args[0] && promptBatch.plan?.chunks.some((chunk) => chunk.status !== 'applied')) {
          fail(new Error('请先完成或移除提示词批次计划'))
          return
        }
        return ai.submit(...args)
      },
    },
    promptBatch,
    catalog,
    catalogStatus,
    panel,
    setPanel,
    openPanel,
    createdGroupId,
    workspace,
    setWorkspace,
    view,
    setView,
    tableView,
    setTableView,
    visibleShots,
    shotIds,
    setShotIds,
    assetIds,
    setAssetIds,
    busy,
    locked,
    error: error || ai.error,
    notice,
    needsSave,
    save,
    fail,
    update,
    complete,
    output,
    download,
    settingsFor,
    modelsFor,
    optionsFor,
    generator,
    setGenerator,
    durations,
    imageVersionIds,
    setDurations: (value: Record<string, number>) => setGenerator({ durations: value }),
    setImageVersionIds: (value: Record<string, string>) => setGenerator({ imageVersionIds: value }),
    imageSettings,
    setImageSettings,
    videoSettings,
    setVideoSettings,
    style,
    setStyle,
    textModel,
    setTextModel,
    change: (patch: Partial<ScriptDocument>) => update(changeScript(doc, { ...doc, ...patch })),
  }
}
export type ScriptNodeController = ReturnType<typeof useScriptNode>
