import { useContext, useEffect, useRef, useState } from 'react'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { ScanFace, X } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  useCanvasEditor,
  useCanvasNodeWritable,
  PersistenceContext,
} from '@/pages/canvas/components/context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useInlineImageFrame } from '@/pages/canvas/hooks/use-inline-image-frame'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { repaintModels, repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { createImageTask } from '@/services/api/image-generation'
import { createImageBatchSubmission } from '@/pages/canvas/editor/image/recipes/submit-batch'
import { insertRecipeDraft } from '@/pages/canvas/editor/image/recipes/draft'
import type { ImageRecipe } from '@/pages/canvas/editor/image/recipes/catalog'
import { detectEmotionFaces } from './face-detection'
import { FaceSelection } from './components/face-selection'
import { EmotionPanel } from './components/emotion-panel'
import type { CanvasFaceBox, CanvasFaceAdjustments } from './types'
import { defaultFaceAdjustments, hasFaceAdjustments } from './utils/face-adjustments'
import { neutralEmotionPreset } from './utils/presets'

function AdjustmentPanel({ nodeId, children }: { nodeId: string; children: React.ReactNode }) {
  const panel = useRef<HTMLDivElement>(null)
  useImageWorkspaceFit(nodeId, panel)
  return (
    <NodeToolbar nodeId={nodeId} isVisible position={Position.Bottom} offset={8}>
      <div
        ref={panel}
        data-canvas-controls
        className="nodrag nopan nowheel pointer-events-auto max-h-[min(76dvh,720px)] overflow-y-auto overscroll-contain rounded-composer text-foreground"
      >
        {children}
      </div>
    </NodeToolbar>
  )
}
export default function EmotionWorkspace({ nodeId, onClose, onBusyChange }: ToolWorkspaceProps) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext),
    flow = useReactFlow()
  const writable = useCanvasNodeWritable(nodeId),
    { catalog } = useCanvasModels(editor)
  const [source] = useState(() => editor.read().nodes.find((n) => n.id === nodeId))
  const asset = source?.data.result
  const model =
    repaintModels(catalog).find((m) => m.id === source?.data.generation?.modelId) ??
    repaintModels(catalog)[0]
  const settings =
    model && asset && repaintSettings(model, source?.data.generation, asset.width / asset.height)
  const resolutionField = model?.fields.find(
    (f) => ['resolution', 'size'].includes(f.key) && f.kind === 'choices',
  )
  const resolutions =
    resolutionField?.kind === 'choices' ? resolutionField.options.map((o) => String(o.value)) : []
  const [chosenResolution, setResolution] = useState(''),
    [count, setCount] = useState(1)
  const resolution = resolutions.includes(chosenResolution)
    ? chosenResolution
    : String(settings?.parameters[resolutionField?.key ?? ''] ?? resolutions[0] ?? '')
  const [faces, setFaces] = useState<CanvasFaceBox[]>([]),
    [active, setActive] = useState(''),
    [selected, setSelected] = useState<string[]>([])
  const [values, setValues] = useState<Record<string, CanvasFaceAdjustments>>({})
  const [manual, setManual] = useState(false),
    [status, setStatus] = useState('正在识别人脸…'),
    [error, setError] = useState('')
  const [busy, setBusy] = useState(false),
    [locked, setLocked] = useState(false)
  const started = useRef(false),
    manualStarted = useRef(false),
    resultId = useRef<string>(undefined)
  const frame = useInlineImageFrame(nodeId, asset ? asset.width / asset.height : 1)
  const [op] = useState(() =>
    asset && save
      ? createImageToolOperation(
          editor,
          save.controller,
          { nodeId, assetId: asset.id, hydration: editor.read().hydration },
          createImageTask,
          '表情调整',
        )
      : undefined,
  )
  const [batch] = useState(() =>
    save ? createImageBatchSubmission(editor, save.controller) : undefined,
  )
  useEffect(() => {
    op?.activate()
    return () => op?.dispose()
  }, [op])
  useEffect(() => {
    if (!asset) return
    const { width, height } = flow.getNodesBounds([nodeId])
    const zoom = flow.getZoom()
    // At overview zoom the face boxes and their labels would be stacked on one thumbnail.
    if (zoom < 1 && Math.max(width, height) * zoom < 224) {
      void flow.fitView({
        nodes: [{ id: nodeId }],
        maxZoom: 1,
        padding: 0.2,
        duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
      })
    }
  }, [asset, flow, nodeId])
  useEffect(() => {
    if (!asset) return
    const controller = new AbortController()
    void detectEmotionFaces(asset.url, controller.signal)
      .then(({ faces: found, failed, width, height }) => {
        if (controller.signal.aborted || manualStarted.current) return
        const result = found.slice(0, 12).map((face) => ({
          ...face,
          x: (face.x * asset.width) / width,
          y: (face.y * asset.height) / height,
          width: (face.width * asset.width) / width,
          height: (face.height * asset.height) / height,
        }))
        setFaces(result)
        setStatus(
          result.length
            ? '识别到 ' + result.length + ' 张人脸，请选择人物'
            : failed
              ? '识别失败，请手动框选'
              : '未识别到人脸，请手动框选',
        )
      })
      .catch(() => {
        if (!controller.signal.aborted && !manualStarted.current) setStatus('识别失败，请手动框选')
      })
    return () => controller.abort()
  }, [asset])
  function select(id: string) {
    setActive(id)
    setSelected((ids) => (ids.includes(id) ? ids : [...ids, id]))
    setManual(false)
  }
  function beginManual() {
    manualStarted.current = true
    setManual(true)
    setStatus('')
  }
  const adjustments = values[active] ?? defaultFaceAdjustments
  const hasChanges = selected.some((id) => hasFaceAdjustments(values[id] ?? defaultFaceAdjustments))
  async function generate() {
    if (started.current || !asset || !source || !settings || !op || !save || !writable || !batch)
      return
    started.current = true
    setBusy(true)
    onBusyChange?.(true)
    setError('')
    try {
      const recipe: ImageRecipe = {
        id: 'emotion',
        faces: faces
          .filter(
            (face) =>
              selected.includes(face.id) && values[face.id] && hasFaceAdjustments(values[face.id]),
          )
          .map((face) => {
            const a = values[face.id]
            const box = [
              face.x / asset.width,
              face.y / asset.height,
              (face.x + face.width) / asset.width,
              (face.y + face.height) / asset.height,
            ].map((n) => Math.max(0, Math.min(1000, Math.round(n * 1000))))
            return {
              box,
              ...(a.presetId !== neutralEmotionPreset.id ? { emotion: a.presetId } : {}),
              ...(a.gazeId ? { gaze: a.gazeId } : {}),
              ...(a.mouthId ? { mouth: a.mouthId } : {}),
            }
          }),
      }
      const parameter =
        resolutionField?.kind === 'choices'
          ? resolutionField.options.find((o) => String(o.value) === resolution)?.value
          : undefined
      const outputSettings =
        resolutionField && parameter !== undefined
          ? {
              ...settings,
              parameters: { ...settings.parameters, [resolutionField.key]: parameter },
            }
          : settings
      let id: string | undefined
      if (count === 1)
        id = await op.run({ prompt: '', settings: outputSettings, imageRecipe: recipe })
      else {
        if (!resultId.current) {
          await save.controller.beforeOperation()
          resultId.current = insertRecipeDraft(editor, nodeId, asset.id, recipe)
          if (resolutionField && parameter !== undefined)
            editor.commands.setParameter(resultId.current, resolutionField.key, parameter)
          editor.commands.setImageBatch(resultId.current, { count })
        }
        await batch(resultId.current)
        id = resultId.current
      }
      onBusyChange?.(false)
      onClose()
      if (id) {
        editor.commands.select(id)
        void flow.fitView({ nodes: [{ id }], maxZoom: 1 })
      }
    } catch (cause) {
      await save.controller.rejectExternalWrite(cause)
      if (editor.read().selectedId === op.nodeId || editor.read().selectedId === resultId.current)
        editor.commands.select(nodeId)
      setLocked(op.frozen || !!resultId.current)
      setError(cause instanceof Error ? cause.message : '表情调整失败')
    } finally {
      started.current = false
      setBusy(false)
      onBusyChange?.(false)
    }
  }
  if (!asset) return null
  const host = document.querySelector<HTMLElement>(
    '.react-flow__node[data-id="' + CSS.escape(nodeId) + '"]',
  )
  const selectToolbar = (
    <div
      data-canvas-controls
      className="nodrag nopan flex w-max max-w-[calc(100vw-24px)] items-center gap-2 rounded-dialog border border-line bg-surface px-2 py-1 text-sm text-foreground shadow-panel"
    >
      {status && (
        <span role="status" className="px-1">
          {status}
        </span>
      )}
      <Button
        size="sm"
        variant="ghost"
        onClick={beginManual}
        disabled={busy || locked || !writable || faces.length >= 12}
      >
        <ScanFace className="size-3.5" />
        手动框选
      </Button>
      <Button
        size="icon"
        variant="ghost"
        aria-label="关闭表情调整"
        disabled={busy}
        onClick={onClose}
      >
        <X className="size-3.5" />
      </Button>
    </div>
  )
  return (
    <InlineImageTool
      label="表情调整"
      busy={busy}
      onClose={onClose}
      canEscape={() => !manual}
      restoreFocus={() => host?.focus({ preventScroll: true })}
    >
      {frame && (
        <div
          data-canvas-controls
          className="nodrag nopan pointer-events-auto fixed rounded-content"
          style={frame}
        >
          <FaceSelection
            faces={faces}
            width={asset.width}
            height={asset.height}
            activeId={active}
            manual={manual}
            disabled={busy || locked || !writable}
            onSelect={select}
            onCancel={() => setManual(false)}
            onAdd={(face) => {
              if (faces.length < 12) {
                setFaces((list) => [...list, face])
                select(face.id)
              }
            }}
          />
        </div>
      )}
      {!manual && (
        <NodeToolbar nodeId={nodeId} isVisible position={Position.Top} offset={18}>
          {selectToolbar}
        </NodeToolbar>
      )}
      {active && !manual && (
        <AdjustmentPanel nodeId={nodeId}>
          <EmotionPanel
            sourceUrl={asset.url}
            faces={faces}
            selectedIds={selected}
            activeId={active}
            width={asset.width}
            height={asset.height}
            adjustments={adjustments}
            resolution={resolution}
            resolutions={resolutions}
            count={count}
            counts={Array.from({ length: model?.maxCanvasOutputs ?? 1 }, (_, i) => i + 1)}
            disabled={busy || !writable}
            generationDisabled={!model || !hasChanges || !!op?.rejected}
            error={error || (!model ? '暂无支持参考图的已启用模型' : null)}
            onSelect={(id) => {
              if (!locked) select(id)
            }}
            onRemove={(id) => {
              if (locked) return
              const remaining = selected.filter((item) => item !== id)
              setSelected(remaining)
              if (active === id) setActive(remaining[0] ?? '')
            }}
            onResolutionChange={(v) => {
              if (!locked) setResolution(v)
            }}
            onCountChange={(v) => {
              if (!locked) setCount(v)
            }}
            onManual={() => {
              if (!locked) beginManual()
            }}
            onChange={(next) => {
              if (!locked) setValues((prev) => ({ ...prev, [active]: next }))
            }}
            onClose={onClose}
            onGenerate={() => void generate()}
          />
        </AdjustmentPanel>
      )}
    </InlineImageTool>
  )
}
