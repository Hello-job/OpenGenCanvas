import { CameraControlsHelp } from './components/camera/camera-frame-tools'
import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import {
  useCallback,
  useContext,
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  Component,
  type ReactNode,
} from 'react'
import { Box, CircleHelp, CloudCheck, X } from 'lucide-react'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { useStore } from 'zustand'
import { useProgress } from '@react-three/drei'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { DirectorDeskShell } from './components/workspace/shell'
import { DirectorViewport } from '@/pages/canvas/director/components/viewport/viewport'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'
import {
  runtimeDirectorProject,
  storedDirectorProject,
  readDirectorDocument,
  resolveDirectorPanoramaConnection,
} from '@/pages/canvas/director/scene/document'
import {
  captureDirectorViewport,
  waitForDirectorViewportFrame,
  type DirectorVideoOptions,
} from '@/pages/canvas/director/rendering/capture'
import { useDirectorVideoExport } from '@/pages/canvas/director/hooks/use-video-export'
import { getCanvasMediaUpload, uploadCanvasMedia } from '@/services/api/media-assets'
import { normalizeVideo } from '@/lib/media/video/engine'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { MediaUploadInput, MediaAsset } from '@/types/media'
import type { DirectorCameraShot } from '@/types/director'
import type { DirectorGenerationController } from '@/pages/canvas/director/hooks/use-director-generation'

type ExportOperation = {
  outputId?: string
  videoSettings?: string
  input: MediaUploadInput
  name: string
  blob?: Blob
  asset?: MediaAsset
  nodeId: string
  inserted: boolean
  shot?: DirectorCameraShot
}
class RenderBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false }
  static getDerivedStateFromError() {
    return { failed: true }
  }
  render() {
    return this.state.failed ? (
      <Alert className="p-6">
        3D 渲染不可用，请检查浏览器 WebGL 支持后重新打开。场景草稿已保留。
      </Alert>
    ) : (
      this.props.children
    )
  }
}
export default function DirectorWorkspace({
  nodeId,
  onClosed,
  generation,
  visible = true,
}: {
  nodeId: string
  onClosed: () => void
  generation: DirectorGenerationController
  visible?: boolean
}) {
  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext)
  const writable = useStore(editor.session, (s) => s.writable)
  const alive = useStore(editor.document, (s) => s.nodes.some((n) => n.id === nodeId))
  const cameraView = session((s) => s.viewMode === 'camera')
  const exporting = session((s) => s.videoExporting)
  const loading = useProgress((s) => s.active)
  const [ready, setReady] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const [canDiscard, setCanDiscard] = useState(false)
  const [captureStatus, setCaptureStatus] = useState<'idle' | 'capturing' | 'done' | 'error'>(
    'idle',
  )
  const operations = useRef(new Map<string, ExportOperation>())
  const capturedAssets = useRef(new Map<string, MediaAsset>())
  const abort = useRef(new AbortController())
  const hydration = useRef(editor.read().hydration)
  const history = useRef(Symbol('director-editor'))
  const outputGate = useRef(false)
  const attemptedOutput = useRef('')
  const previewOperation = useRef<ExportOperation | null>(null)
  const previewGate = useRef(false)
  const appliedRequest = useRef(
    generation.request?.status === 'applied'
      ? `${generation.request.requestId}:${generation.sceneVersion}`
      : '',
  )
  const current = useCallback(() => {
    const state = editor.read(),
      node = state.nodes.find((n) => n.id === nodeId)
    if (!node || node.type !== 'director' || state.hydration !== hydration.current)
      throw new Error('导演台已删除或画布已重新载入')
    return node
  }, [editor, nodeId])
  useEffect(() => {
    const activeAbort = new AbortController(),
      historyId = history.current
    abort.current = activeAbort
    const node = current()
    if (!node.data.director) return
    const project = runtimeDirectorProject(node.data.director),
      panorama = resolveDirectorPanoramaConnection(nodeId, editor.read().nodes, editor.read().edges)
    project.scene = {
      ...project.scene,
      panoramaAssetId: panorama?.assetId,
      panoramaUrl: panorama?.url,
    }
    session.getState().open(nodeId, project)
    if (node.data.director.project.scene.panoramaAssetId !== panorama?.assetId)
      session.setState({ dirty: true })
    const stage = () => {
      const state = session.getState()
      if (!state.project || !state.dirty || !editor.read().writable) return
      try {
        const node = current(),
          project = storedDirectorProject(state.project)
        if (JSON.stringify(node.data.director?.project) !== JSON.stringify(project)) {
          const doc = { ...node.data.director!, project, updatedAt: new Date().toISOString() }
          if (!readDirectorDocument(doc))
            throw new Error('场景数据超出限制，请减少对象、路径点或截图数量')
          editor.commands.setDirector(nodeId, doc)
        }
        session.getState().markStaged()
        setError('')
      } catch (e) {
        setCanDiscard(operations.current.size > 0)
        setError(e instanceof Error ? e.message : '场景保存失败')
      }
    }
    const unsubscribe = session.subscribe(stage)
    stage()
    setReady(true)
    return () => {
      unsubscribe()
      activeAbort.abort()
      session.getState().setMotionPlaying(false)
      if (session.getState().activeNodeId === nodeId) session.getState().close()
      editor.commands.endHistory(historyId)
    }
  }, [current, editor, nodeId])
  useEffect(() => {
    session.setState({ editable: writable && !busy })
    if (!writable) {
      session.getState().setVideoExporting(false)
      session.getState().setMotionPlaying(false)
      abort.current.abort()
    }
  }, [writable, busy])
  useEffect(() => {
    if (!alive) onClosed()
  }, [alive, onClosed])
  useEffect(() => {
    const request = generation.request
    const state = session.getState()
    if (
      !ready ||
      state.activeNodeId !== nodeId ||
      request?.status !== 'applied' ||
      appliedRequest.current === `${request.requestId}:${generation.sceneVersion}`
    )
      return
    appliedRequest.current = `${request.requestId}:${generation.sceneVersion}`
    session.setState({
      project: runtimeDirectorProject(current().data.director!),
      dirty: false,
      selectedObjectId: null,
      selectedCrowdId: null,
      selectedCameraPathId: null,
      selectedCameraPathPointId: null,
      selectedTimelineClipId: null,
      motionPlaying: false,
      motionProgress: 0,
    })
  }, [ready, generation.request, generation.sceneVersion, current, nodeId])
  useEffect(() => {
    const state = session.getState()
    if (!ready || state.activeNodeId !== nodeId || !state.project) return
    if (state.project.scene.panoramaAssetId !== generation.reference?.assetId)
      state.updateScene({
        panoramaAssetId: generation.reference?.assetId,
        panoramaUrl: generation.reference?.url,
      })
  }, [ready, nodeId, generation.reference?.assetId, generation.reference?.url])
  const scope = async (purpose: 'director-shot' | 'director-video'): Promise<ExportOperation> => {
    if (!persistence || !editor.read().writable) throw new Error('当前没有画布编辑资格')
    if (loading) throw new Error('模型仍在加载，请稍后重试')
    if (session.getState().dirty) throw new Error('场景数据尚未进入画布，请先处理错误')
    const access = await persistence.controller.beforeOperation(),
      node = current()
    return {
      input: {
        ...access,
        requestId: crypto.randomUUID(),
        nodeId,
        documentUpdatedAt: node.data.director!.updatedAt,
        kind: purpose === 'director-shot' ? 'image' : 'video',
        purpose,
      },
      nodeId: crypto.randomUUID(),
      name: purpose === 'director-shot' ? '导演台截图' : '导演台视频',
      inserted: false,
    }
  }
  const check = (op: ExportOperation) => {
    const node = current()
    if (!editor.read().writable) throw new Error('画布编辑资格已改变')
    if (
      op.outputId &&
      !op.inserted &&
      !node.data.director?.generation?.outputs?.some(
        (output) => output.id === op.outputId && output.status === 'pending',
      )
    )
      throw new Error('输出已取消或被新的请求替代')
    if (!op.inserted && node.data.director?.updatedAt !== op.input.documentUpdatedAt)
      throw new Error('场景已变化，请重试原导出或放弃本次导出')
    if (op.inserted && !editor.read().nodes.some((n) => n.id === op.nodeId))
      throw new Error('导出结果已被删除或撤销')
    return node
  }
  const finish = async (op: ExportOperation) => {
    if (!persistence) throw new Error('保存服务不可用')
    check(op)
    if (!op.inserted) {
      if (!op.asset) {
        if (!op.blob) throw new Error('导出文件尚未准备好')
        op.asset = await uploadCanvasMedia(op.input, op.blob)
      }
      const source = check(op),
        asset = op.asset
      capturedAssets.current.set(asset.id, asset)
      let director = source.data.director!
      if (op.shot) {
        const shot = { ...op.shot, assetId: asset.id, url: asset.url }
        const project = {
          ...session.getState().project!,
          cameraShots: [...(session.getState().project?.cameraShots ?? []), shot],
        }
        director = {
          ...director,
          schemaVersion: 1,
          project: storedDirectorProject(project),
          preview: { assetId: asset.id },
          updatedAt: op.outputId ? director.updatedAt : new Date().toISOString(),
        }
      }
      if (op.outputId && director.generation) {
        director = {
          ...director,
          generation: {
            ...director.generation,
            outputs: director.generation.outputs?.map((output) =>
              output.id === op.outputId ? { ...output, status: 'applied' } : output,
            ),
          },
        }
      }
      const result: CanvasNode = {
        id: op.nodeId,
        type: op.input.kind,
        schemaVersion: 1,
        name: op.name,
        position: { x: 0, y: 0 },
        data: { text: '', prompt: '', result: asset },
      }
      result.position = imageResultPosition(
        source,
        result,
        editor.read().nodes,
        editor.read().catalog,
      )
      editor.commands.insertDirectorExport(nodeId, op.input.documentUpdatedAt!, result, director)
      session.setState({ project: runtimeDirectorProject(director), dirty: false })
      op.inserted = true
    }
    await persistence.controller.flush()
    check(op)
  }
  const failure = (e: unknown) => {
    if (e instanceof APIError && (e.status === 409 || e.status === 423))
      persistence?.controller.rejectExternalWrite(e)
    setCanDiscard(operations.current.size > 0)
    setError(e instanceof Error ? e.message : '导出或保存失败，请重试')
  }
  const capture = async () => {
    const originalView = session.getState().viewMode
    if (busy || exporting) return
    setBusy(true)
    setError('')
    setCaptureStatus('capturing')
    try {
      let op = operations.current.get('shot')
      if (!op) {
        op = await scope('director-shot')
        operations.current.set('shot', op)
        const state = session.getState(),
          camera = state.project?.objects.find(
            (o) => o.id === state.project?.activeCameraId && o.kind === 'camera',
          )
        if (!camera) throw new Error('请先添加并选择机位')
        state.setViewMode('camera')
        await waitForDirectorViewportFrame(session.getState().project)
        op.blob = await captureDirectorViewport('director-shot.png', abort.current.signal)
        op.shot = {
          id: crypto.randomUUID(),
          cameraId: camera.id,
          name: `${camera.name} 截图`,
          assetId: '',
          url: '',
          createdAt: new Date().toISOString(),
        }
        op.name = op.shot.name
      }
      await finish(op)
      operations.current.delete('shot')
      setCaptureStatus('done')
    } catch (e) {
      failure(e)
      setCaptureStatus('error')
    } finally {
      if (session.getState().activeNodeId === nodeId) session.getState().setViewMode(originalView)
      setBusy(false)
    }
  }
  const beforeVideo = async (options?: DirectorVideoOptions) => {
    const settings =
      options &&
      JSON.stringify([
        options.cameraId,
        options.aspectRatio,
        options.resolution,
        options.fps,
        options.start,
        options.end,
      ])
    try {
      setError('')
      const old = operations.current.get('video')
      if (old) {
        check(old)
        if (old.videoSettings === settings) {
          return old.blob ? ('resume' as const) : ('record' as const)
        }
        if (old.blob || old.asset || old.inserted || old.outputId) {
          throw new Error('上次导出尚待保存，请按原设置重试或放弃上次导出')
        }
      }
      operations.current.set('video', {
        ...(await scope('director-video')),
        videoSettings: settings,
      })
      return 'record' as const
    } catch (e) {
      failure(e)
      return false as const
    }
  }
  const video = async (file: File) => {
    setBusy(true)
    try {
      const op = operations.current.get('video')
      if (!op) throw new Error('导出版本已失效')
      check(op)
      op.blob ??= await normalizeVideo(file, abort.current.signal)
      await finish(op)
      operations.current.delete('video')
      return true
    } catch (e) {
      failure(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const automaticVideo = useDirectorVideoExport(video, beforeVideo)
  const workspaceError = error || automaticVideo.error
  const executeOutput = useEffectEvent(async () => {
    const output = current().data.director?.generation?.outputs?.find(
      (item) => item.status === 'pending',
    )
    if (!output || outputGate.current) return
    const key = `${output.id}:${generation.outputAttempt}`
    if (attemptedOutput.current === key) return
    attemptedOutput.current = key
    outputGate.current = true
    setBusy(true)
    try {
      if (current().data.director?.updatedAt !== output.documentUpdatedAt)
        throw new Error('场景已修改，请取消旧输出并重新请求')
      const state = session.getState()
      const camera = state.project?.objects.find(
        (object) => object.id === output.cameraId && object.kind === 'camera',
      )
      if (!camera || !state.project) throw new Error('输出机位已删除')
      const purpose = output.kind === 'image' ? 'director-shot' : 'director-video'
      let op = operations.current.get(output.id)
      if (!op) {
        op = await scope(purpose)
        op.input.requestId = output.id
        op.nodeId = output.id
        op.outputId = output.id
        operations.current.set(output.id, op)
        op.asset =
          (await getCanvasMediaUpload(persistence!.controller.canvasId, output.id)) ?? undefined
        check(op)
      }
      session.setState({
        project: { ...state.project, activeCameraId: camera.id },
        viewMode: 'camera',
        cameraViewDraft: null,
        dirty: false,
      })
      await waitForDirectorViewportFrame(session.getState().project)
      if (output.kind === 'image') {
        if (!op.asset)
          op.blob ??= await captureDirectorViewport('director-shot.png', abort.current.signal)
        op.shot ??= {
          id: output.id,
          cameraId: camera.id,
          name: `${camera.name} 截图`,
          assetId: '',
          url: '',
          createdAt: new Date().toISOString(),
        }
        op.name = op.shot.name
        await finish(op)
      } else {
        if (op.asset) {
          await finish(op)
          operations.current.delete(output.id)
          return
        }
        operations.current.set('video', op)
        if (!(await automaticVideo.exportVideo()))
          throw new Error('视频导出未完成，请检查浏览器支持后重试')
      }
      operations.current.delete(output.id)
    } catch (cause) {
      const receipt = editor
        .read()
        .nodes.find((node) => node.id === nodeId)
        ?.data.director?.generation?.outputs?.find((item) => item.id === output.id)
      if (receipt?.status === 'applied' && persistence?.controller.dirty) {
        generation.reportOutputError(cause instanceof Error ? cause.message : '输出待保存', true)
        return
      }
      if (
        !editor
          .read()
          .nodes.find((node) => node.id === nodeId)
          ?.data.director?.generation?.outputs?.some(
            (item) => item.id === output.id && item.status === 'pending',
          )
      )
        return
      failure(cause)
      generation.reportOutputError(cause instanceof Error ? cause.message : '导演台输出失败')
    } finally {
      outputGate.current = false
      setBusy(false)
    }
  })
  const pendingOutputId =
    generation.request?.status === 'applied'
      ? generation.request.outputs?.find((output) => output.status === 'pending')?.id
      : undefined
  useEffect(() => {
    if (outputGate.current && !pendingOutputId) session.getState().setVideoExporting(false)
    if (
      !ready ||
      loading ||
      busy ||
      exporting ||
      !writable ||
      !generation.saveConfirmed ||
      generation.issue ||
      !pendingOutputId
    )
      return
    void executeOutput()
  }, [
    ready,
    loading,
    busy,
    exporting,
    writable,
    pendingOutputId,
    generation.saveConfirmed,
    generation.outputAttempt,
    generation.issue,
  ])
  const savePreview = async () => {
    let op = previewOperation.current
    const source = current()
    if (!op || op.input.documentUpdatedAt !== source.data.director!.updatedAt) {
      op = await scope('director-shot')
      session.getState().setViewMode('camera')
      await waitForDirectorViewportFrame(session.getState().project)
      op.blob = await captureDirectorViewport('director-preview.png', abort.current.signal)
      previewOperation.current = op
    }
    op.asset ??= await uploadCanvasMedia(op.input, op.blob!)
    const latest = check(op)
    editor.commands.setDirector(nodeId, {
      ...latest.data.director!,
      preview: { assetId: op.asset.id },
    })
    await persistence!.controller.flush()
  }
  const preparePreview = useEffectEvent(async () => {
    if (previewGate.current) return
    previewGate.current = true
    setBusy(true)
    try {
      await savePreview()
    } catch (cause) {
      failure(cause)
      generation.reportOutputError(
        cause instanceof Error ? cause.message : '节点预览保存失败',
        !!editor.read().nodes.find((node) => node.id === nodeId)?.data.director?.preview &&
          !!persistence?.controller.dirty,
      )
    } finally {
      previewGate.current = false
      setBusy(false)
    }
  })
  useEffect(() => {
    if (
      visible ||
      !ready ||
      loading ||
      busy ||
      exporting ||
      !writable ||
      pendingOutputId ||
      !generation.saveConfirmed ||
      generation.issue ||
      current().data.director?.preview
    )
      return
    void preparePreview()
  }, [
    visible,
    ready,
    loading,
    busy,
    exporting,
    writable,
    pendingOutputId,
    generation.saveConfirmed,
    generation.issue,
    generation.outputAttempt,
    current,
  ])
  const sendShot = async (id: string) => {
    if (busy) return false
    setBusy(true)
    setError('')
    try {
      let op = operations.current.get(id)
      if (!op) {
        const shot = session.getState().project?.cameraShots?.find((s) => s.id === id)
        if (!shot) throw new Error('截图不存在')
        const source = current()
        const asset =
          capturedAssets.current.get(shot.assetId) ??
          source.data.directorAssets?.find((a) => a.id === shot.assetId)
        if (!asset) throw new Error('请保存并重新打开导演台以读取截图素材')
        op = await scope('director-shot')
        op.name = shot.name
        op.asset = asset
        op.blob = new Blob()
        operations.current.set(id, op)
      }
      await finish(op)
      operations.current.delete(id)
      return true
    } catch (e) {
      failure(e)
      return false
    } finally {
      setBusy(false)
    }
  }
  const close = async () => {
    if (busy || exporting) return
    if (!writable) {
      onClosed()
      return
    }
    setBusy(true)
    try {
      if (session.getState().dirty) throw new Error('场景仍有未保存的编辑')
      // Preview upload changes only the asset reference, never creates an output
      // node. Keep the same upload identity/bytes when a response is unknown.
      if (ready && !loading && !pendingOutputId) {
        await savePreview()
      }
      await persistence?.controller.flush()
      onClosed()
    } catch (e) {
      failure(e)
    } finally {
      setBusy(false)
    }
  }
  const content = (
    <Dialog.Root
      open
      onOpenChange={(open) => {
        if (!open) void close()
      }}
    >
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-[130] bg-black" />
        <Dialog.Content
          data-canvas-controls
          aria-describedby={undefined}
          className="fixed inset-0 z-[131] flex size-full flex-col border-0 bg-inset text-sm text-contrast outline-none"
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onEscapeKeyDown={(e) => {
            e.preventDefault()
            if (
              e.target instanceof HTMLElement &&
              e.target.closest('[data-director-inline-rename]')
            )
              return
            if (
              generation.chatOpen &&
              e.target instanceof HTMLElement &&
              e.target.closest('[data-director-chat], [data-agent-panel]')
            ) {
              generation.setChatOpen(false)
              return
            }
            const state = session.getState()
            if (state.viewMode === 'camera' && !busy && !exporting) {
              state.setViewMode('director')
              return
            }
            if (state.cameraPathDraft) {
              state.cancelCameraPathDrawing()
              return
            }
            if (state.characterPathDraft) {
              state.cancelCharacterPathDrawing()
              return
            }
            if (state.motionPlaying) {
              state.setMotionPlaying(false)
              return
            }
            if (!busy && !exporting) void close()
          }}
        >
          <Dialog.Title className="sr-only">3D 导演台</Dialog.Title>
          <div
            data-canvas-controls
            className="pointer-events-none absolute top-1 left-2 z-40 flex max-w-[calc(100%-1rem)] flex-wrap items-center gap-1.5 sm:left-3 [&>*]:pointer-events-auto"
          >
            <Button
              variant="secondary"
              size="icon"
              className="size-10 rounded-xl bg-panel shadow-panel"
              disabled={busy || exporting}
              aria-label="关闭 3D 导演台"
              onClick={() => void close()}
            >
              <X className="size-3.5" />
            </Button>
            <div className="flex h-10 items-center gap-2 rounded-xl bg-panel px-2 shadow-panel">
              <Box className="hidden size-3.5 sm:block" />
              <span className="hidden sm:inline">3D 导演台</span>
              {cameraView ? (
                <CameraControlsHelp />
              ) : (
                <Popover.Root>
                  <Popover.Trigger asChild>
                    <Button size="icon" variant="ghost" aria-label="使用帮助">
                      <CircleHelp className="size-3.5" />
                    </Button>
                  </Popover.Trigger>
                  <Popover.Content
                    cornerRadius="menu"
                    align="start"
                    sideOffset={8}
                    className="z-50 w-56 space-y-2 rounded-xl border border-border bg-panel p-3 shadow-panel"
                  >
                    <strong>视口操作</strong>
                    {[
                      ['旋转视角', '拖动'],
                      ['平移视角', '中键拖动'],
                      ['缩放', '滚轮'],
                      ['移动 / 旋转 / 缩放', 'W / E / R'],
                      ['聚焦选中对象', 'F'],
                      ['重置视角', 'Q'],
                    ].map(([name, key]) => (
                      <div key={name} className="flex justify-between gap-3">
                        <span>{name}</span>
                        <kbd>{key}</kbd>
                      </div>
                    ))}
                  </Popover.Content>
                </Popover.Root>
              )}
              <span
                role="status"
                title={persistence?.status.message}
                className="block max-w-14 truncate text-muted-foreground md:max-w-24 lg:max-w-36"
              >
                <CloudCheck className="mr-1 hidden size-3.5 align-[-2px] lg:inline" />
                {persistence?.status.message ||
                  {
                    saved: '已保存',
                    saving: '保存中…',
                    draft: '待保存',
                    error: '保存失败',
                    readonly: '只读',
                    conflict: '版本冲突',
                    loading: '加载中…',
                  }[persistence?.status.mode ?? 'loading']}
              </span>
            </div>
            {exporting && (
              <Button
                variant="ghost"
                size="sm"
                onClick={() => session.getState().setVideoExporting(false)}
              >
                取消导出
              </Button>
            )}
            {workspaceError && workspaceError !== persistence?.status.message && (
              <FormError>{workspaceError}</FormError>
            )}
            {error && canDiscard && (
              <Button
                variant="ghost"
                size="sm"
                disabled={busy || exporting}
                onClick={() => {
                  operations.current.clear()
                  setCanDiscard(false)
                  setError('')
                }}
              >
                放弃本次导出
              </Button>
            )}
          </div>
          {ready && (
            <div
              className="relative min-h-0 flex-1"
              onPointerDownCapture={() => {
                session.getState().setHistoryGesture(true)
                editor.commands.beginHistory(history.current)
              }}
              onPointerUpCapture={() => {
                session.getState().setHistoryGesture(false)
                editor.commands.endHistory(history.current)
              }}
              onPointerCancelCapture={() => {
                session.getState().setHistoryGesture(false)
                editor.commands.endHistory(history.current)
              }}
            >
              <fieldset disabled={busy || exporting || !writable} className="contents">
                <RenderBoundary>
                  <DirectorDeskShell
                    generation={generation}
                    captureStatus={captureStatus}
                    onCapture={() => void capture()}
                    videoStatus={automaticVideo.status}
                    videoSupported={automaticVideo.supported}
                    onExport={(options) => void automaticVideo.exportVideo(options)}
                    onSendCameraShotToCanvas={sendShot}
                  />
                </RenderBoundary>
              </fieldset>
              {(!writable || busy) && (
                <div className="absolute inset-x-0 top-12 bottom-0 z-50 cursor-wait" />
              )}
            </div>
          )}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  )
  if (!visible)
    return (
      <div
        aria-hidden="true"
        inert
        className="pointer-events-none fixed top-0 -left-[200vw] flex h-[720px] w-[1280px]"
        data-director-offscreen
      >
        {ready && (
          <RenderBoundary>
            <DirectorViewport interactive={false} />
          </RenderBoundary>
        )}
      </div>
    )
  return content
}
