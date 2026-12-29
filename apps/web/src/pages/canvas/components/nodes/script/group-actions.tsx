import { useQuery } from '@tanstack/react-query'
import { quoteGroup } from '../../groups/execute-group'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useContext, useRef, useState } from 'react'
import { useStore } from 'zustand'
import { NodeToolbar, Position } from '@xyflow/react'
import { Play, Square, Video, X, ArrowUp } from 'lucide-react'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { ImageGenerationContext } from '@/pages/canvas/components/nodes/image/execution-context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { useImageTasks } from '@/pages/canvas/hooks/use-canvas-image-data'
import { ModelControls } from '@/pages/canvas/components/model-controls'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { Tooltip } from '@opengencanvas/ui/components/ui/beui/tooltip'
import { imageInput, isActiveTask } from '@/pages/canvas/editor/image/generation'
import { selectModel, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { videoFromScriptImageGroup } from '@/pages/canvas/editor/script/video-from-group'
import { scriptViewValue } from '@/pages/canvas/editor/script/versions'
import type { CanvasNode } from '@/pages/canvas/editor/document'

export function ScriptGroupActions({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    execution = useContext(ImageGenerationContext)
  const { catalog } = useCanvasModels(editor),
    tasks = useImageTasks(editor)
  const writable = useStore(editor.session, (s) => s.writable)
  const nodes = useStore(editor.document, (s) => s.nodes)
  const nodeTasks = useStore(editor.images.state, (s) => s.nodeTasks),
    submissions = useStore(editor.images.state, (s) => s.submissions)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [video, setVideo] = useState(false)
  const stop = useRef(false)
  const members = nodes.filter((n) => node.data.group?.members.includes(n.id))
  const done = members.filter((n) => !!n.data.result).length
  const unknown = members.some(
    (n) =>
      submissions[n.id]?.retryable ||
      tasks[nodeTasks[n.id]]?.status === 'uncertain' ||
      (!!nodeTasks[n.id] && !tasks[nodeTasks[n.id]]),
  )
  const pending = members.filter(
    (n) =>
      !n.data.result &&
      !submissions[n.id]?.pending &&
      !isActiveTask(tasks[nodeTasks[n.id]]) &&
      tasks[nodeTasks[n.id]]?.status !== 'succeeded' &&
      !submissions[n.id]?.retryable &&
      tasks[nodeTasks[n.id]]?.status !== 'uncertain' &&
      (!nodeTasks[n.id] || !!tasks[nodeTasks[n.id]]),
  )
  const source = nodes.find(
    (item) => item.id === node.data.group?.scriptSource?.nodeId && item.type === 'script',
  )
  const savedSettings = source?.data.scriptView?.generator?.video
  const origin = node.data.group?.scriptSource
  const superseded = nodes.some(
    (item) =>
      item.data.group?.scriptSource?.nodeId === origin?.nodeId &&
      item.data.group?.scriptSource?.kind === 'image' &&
      (item.data.group.scriptSource.sequence ?? 0) > (origin?.sequence ?? 0),
  )
  const availableFrames = (node.data.group?.members ?? []).filter((id, index) => {
    const frame = nodes.find((item) => item.id === id)
    return (
      frame?.type === 'image' &&
      !!frame.data.result &&
      !frame.data.layerComposition &&
      source?.data.script?.shots.some((shot) => shot.id === origin?.itemIds[index])
    )
  }).length
  const videoUnavailable = !source
    ? '来源脚本不存在'
    : superseded
      ? '请使用最新分镜组'
      : !availableFrames
        ? '此组尚无与镜头匹配的已生成图片'
        : ''
  const models = catalog.filter(
    (m) =>
      m.kind === 'video' &&
      m.canGenerate &&
      (m.maxImages ?? 0) >= 1 &&
      (m.minImages ?? 0) <= 1 &&
      (m.minVideos ?? 0) === 0,
  )
  const candidate = models[0]
  const settings = savedSettings ?? (candidate ? selectModel(undefined, candidate) : undefined)
  const model = catalog.find((m) => m.id === settings?.modelId)
  const scopeId = useStore(editor.session, (s) => s.scopeId)
  const videoPrice = useQuery({
    queryKey: [
      'script-videos-quote',
      scopeId,
      node.id,
      settings,
      source?.data.script,
      node.data.group,
      members.map((m) => m.data.result?.id),
    ],
    enabled: video && !!model && !!settings && !!scopeId && !videoUnavailable && !busy,
    retry: false,
    queryFn: ({ signal }) => {
      const current = editor.read()
      const plan = videoFromScriptImageGroup(node, current, model!, settings!, catalog)
      return quoteGroup(
        {
          nodes: [...current.nodes, ...plan.graph.nodes],
          edges: [...current.edges, ...plan.graph.edges],
        },
        plan.outputs,
        catalog,
        scopeId!,
        signal,
      )
    },
  })
  const setSettings = (value: GenerationSettings) => {
    try {
      const current = editor.read()
      const script = current.nodes.find((item) => item.id === source?.id && item.data.script)
      if (!current.writable || !script) throw new Error('来源脚本已删除或当前只读')
      const view = scriptViewValue(script)
      editor.commands.setScriptView(script.id, {
        ...view,
        generator: { ...view.generator, video: value },
      })
      setError('')
    } catch (e) {
      setError(e instanceof Error ? e.message : '配置修改失败')
    }
  }
  const run = async () => {
    if (busy || !writable || !persistence || !execution) return
    setBusy(true)
    setError('')
    stop.current = false
    try {
      await persistence.controller.beforeOperation()
      const current = editor.read(),
        group = current.nodes.find((n) => n.id === node.id)
      if (!current.writable || !group?.data.group) throw new Error('分组已删除或当前只读')
      const state = editor.images.read()
      const ids = group.data.group.members.filter((id) => {
        const child = current.nodes.find((n) => n.id === id),
          taskId = state.nodeTasks[id],
          task = state.tasks[taskId]
        return (
          child &&
          !child.data.result &&
          !state.submissions[id]?.pending &&
          !state.submissions[id]?.retryable &&
          !isActiveTask(task) &&
          task?.status !== 'succeeded' &&
          task?.status !== 'uncertain' &&
          (!taskId || !!task)
        )
      })
      if (!ids.length) throw new Error('没有可提交的未完成节点')
      for (const id of ids) imageInput(current, catalog, id)
      for (const id of ids) {
        if (
          stop.current ||
          !editor.read().writable ||
          !editor.read().nodes.some((n) => n.id === node.id)
        )
          break
        await execution.submit(id)
      }
      const failures = ids.filter((id) => editor.images.read().submissions[id]?.error)
      if (failures.length) setError(`${failures.length} 项提交未完成，请在对应节点核对原请求`)
    } catch (e) {
      setError(e instanceof Error ? e.message : '提交失败')
    } finally {
      setBusy(false)
    }
  }
  const createVideo = async () => {
    if (busy || !writable || !persistence || !model || !settings) return
    setBusy(true)
    setError('')
    let inserted = false
    try {
      await persistence.controller.beforeOperation()
      const current = editor.read(),
        group = current.nodes.find((n) => n.id === node.id)
      if (!group || !current.writable) throw new Error('分镜组已删除或当前只读')
      const prepared = videoFromScriptImageGroup(group, current, model, settings, catalog)
      const combined = {
        nodes: [...current.nodes, ...prepared.graph.nodes],
        edges: [...current.edges, ...prepared.graph.edges],
      }
      for (const id of prepared.outputs) imageInput(combined, catalog, id)
      const script = current.nodes.find(
        (item) => item.id === group.data.group?.scriptSource?.nodeId,
      )
      if (!script?.data.script) throw new Error('来源脚本不存在')
      editor.commands.setScript(script.id, script.data.script, prepared.graph, prepared.scriptView)
      inserted = true
      await persistence.controller.flush()
      if (prepared.groupId) editor.commands.select(prepared.groupId)
      setVideo(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : inserted ? '保存失败，草稿已保留' : '创建失败')
    } finally {
      setBusy(false)
    }
  }
  return (
    <>
      {busy ? (
        <Tooltip content="只停止后续提交，已接受任务继续执行">
          <Button
            size="sm"
            variant="ghost"
            onClick={() => {
              stop.current = true
            }}
          >
            <Square className="size-3.5" />
            停止后续提交
          </Button>
        </Tooltip>
      ) : (
        <Tooltip
          content={
            !execution
              ? '生成服务不可用'
              : unknown
                ? '未知请求请先在子节点核对'
                : !pending.length
                  ? '没有未完成节点'
                  : null
          }
        >
          <span>
            <Button
              size="sm"
              variant="brand"
              disabled={!writable || !execution || !pending.length}
              onClick={() => void run()}
            >
              <Play className="size-3.5" />
              运行未完成
            </Button>
          </span>
        </Tooltip>
      )}
      <span role="status" className="px-2 text-muted-foreground tabular-nums">
        {done}/{members.length}
      </span>
      {node.data.group?.scriptSource?.kind === 'image' && (
        <Tooltip content={videoUnavailable || null}>
          <span>
            <Button
              size="sm"
              variant="ghost"
              disabled={!writable || busy || !!videoUnavailable}
              onClick={() => setVideo((v) => !v)}
            >
              <Video className="size-3.5" />
              生成视频
            </Button>
          </span>
        </Tooltip>
      )}
      {error && <Alert className="w-full px-2 py-1">{error}</Alert>}
      <NodeToolbar isVisible={video} position={Position.Bottom} offset={12}>
        <section
          aria-label="分镜组视频生成器"
          data-canvas-controls
          className="nodrag nopan nowheel flex w-[min(660px,calc(100vw-24px))] flex-wrap items-center gap-2 rounded-xl border border-line bg-surface p-3 text-sm shadow-panel"
        >
          <IconButton aria-label="关闭视频生成器" disabled={busy} onClick={() => setVideo(false)}>
            <X />
          </IconButton>
          <ModelControls
            node={{ ...node, type: 'video', data: { text: '', prompt: '', generation: settings } }}
            store={editor}
            modelKind="video"
            allowedModelIds={models.map((item) => item.id)}
            disabled={busy}
            onModelChange={(id) => {
              const m = catalog.find((m) => m.id === id)
              if (m) setSettings(selectModel(settings, m))
            }}
            onParameterChange={(key, value) => {
              if (settings)
                setSettings({ ...settings, parameters: { ...settings.parameters, [key]: value } })
            }}
          />
          <span className="ml-auto text-muted-foreground">
            {availableFrames} 个可用首帧 ·{' '}
            {videoPrice.data ?? (videoPrice.isError ? '无法估算总价' : '估算中…')}
          </span>
          <IconButton
            aria-label="创建首帧视频组"
            disabled={busy || !model?.canGenerate || !!videoUnavailable}
            variant="primary"
            className="rounded-[var(--radius-control)]"
            onClick={() => void createVideo()}
          >
            <ArrowUp />
          </IconButton>
          {error && <Alert className="w-full">{error}</Alert>}
        </section>
      </NodeToolbar>
    </>
  )
}
