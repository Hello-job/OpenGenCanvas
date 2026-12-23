import { FormError } from '@openmera/ui/components/ui/form-error'
import { useAppConfirmation } from '@openmera/ui/hooks/use-app-confirmation'
import { lazy, Suspense, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import { motion, useReducedMotion } from 'motion/react'
import { useStore } from 'zustand'
import { useBlocker } from '@tanstack/react-router'
import { NodeToolbar, Position, useReactFlow } from '@xyflow/react'
import { PersistenceContext, useCanvasEditor } from '@/pages/canvas/components/context'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { createImageToolOperation } from '@/pages/canvas/editor/image/tool-generation'
import { repaintModels, repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import { createImageTask } from '@/services/api/image-generation'
import { ImageToolGenerateButton } from './generate-button'
import { RepaintControls } from './repaint/controls'
import { MultiAnglePanel } from './multi-angle/components/multi-angle-panel'
import { Button } from '@openmera/ui/components/ui/beui/button/base'
import { DEFAULT_IMAGE_ANGLE_VALUES } from '@/pages/canvas/editor/image/multi-angle/constants'
import { DEFAULT_IMAGE_LIGHTING_VALUES } from '@/pages/canvas/editor/image/lighting/default-values'
import { mapImageAngleValuesToRequest } from '@/pages/canvas/editor/image/multi-angle/utils/request-mapping'
import type { ImageRecipe } from '@/pages/canvas/editor/image/recipes/catalog'
import { buildImageLightingRequest } from '@/pages/canvas/editor/image/lighting/utils/request-mapping'

const ImageLightingPanel = lazy(() =>
  import('./lighting/components/panel').then((module) => ({ default: module.ImageLightingPanel })),
)

export function ProcessingWorkspace({
  nodeId,
  onClose,
  onBusyChange,
  kind,
}: ToolWorkspaceProps & { kind: 'lighting' | 'multi-angle' | 'enhance' }) {
  const confirmAction = useAppConfirmation()

  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext),
    flow = useReactFlow()
  const { catalog } = useCanvasModels(editor)
  const models = repaintModels(catalog)
  const [source] = useState(() => editor.read().nodes.find((node) => node.id === nodeId))
  const asset = source?.data.result,
    ratio = asset ? asset.width / asset.height : 1
  const label = { lighting: '打光', 'multi-angle': '多角度', enhance: '增强' }[kind]
  const [instruction, setInstruction] = useState(() => source?.data.prompt ?? '')
  const [angle, setAngle] = useState(() => ({ ...DEFAULT_IMAGE_ANGLE_VALUES }))
  const [lighting, setLighting] = useState(() => structuredClone(DEFAULT_IMAGE_LIGHTING_VALUES))
  const [settings, setSettings] = useState(() => {
    const model = models.find((item) => item.id === source?.data.generation?.modelId) ?? models[0]
    return model ? repaintSettings(model, source?.data.generation, ratio) : undefined
  })
  const [operation] = useState(() => {
    if (!asset || !persistence) throw new Error('图片或保存服务不可用')
    return createImageToolOperation(
      editor,
      persistence.controller,
      { nodeId, assetId: asset.id, hydration: editor.read().hydration },
      createImageTask,
      label,
    )
  })
  const writable = useStore(editor.session, (state) => state.writable)
  const current = useStore(
    editor.document,
    (state) => state.nodes.find((node) => node.id === nodeId)?.data.result?.id,
  )
  const [busy, setBusy] = useState(false),
    [error, setError] = useState('')
  const pending = useRef(false),
    mounted = useRef(true),
    focusTarget = useRef(nodeId)
  const invalid = !writable || current !== asset?.id
  useEffect(() => {
    mounted.current = true
    operation.activate()
    return () => {
      mounted.current = false
      operation.dispose()
    }
  }, [operation])
  useBlocker({
    shouldBlockFn: async () =>
      pending.current && !(await confirmAction('生成尚未提交完成，仍要离开？')),
    enableBeforeUnload: () => pending.current,
  })
  const submit = async () => {
    if (pending.current || invalid) return
    pending.current = true
    onBusyChange?.(true)
    setBusy(true)
    setError('')
    try {
      const light = buildImageLightingRequest(asset!.id, lighting)
      const a = mapImageAngleValuesToRequest(angle)
      const imageRecipe: ImageRecipe =
        kind === 'lighting'
          ? {
              id: kind,
              options: {
                angle: light.angle.preset,
                brightness: String(light.brightnessPercent),
                kelvin: String(light.temperatureK),
                rim: String(light.rimEnabled),
                rimAngle: light.rimPreset,
              },
            }
          : kind === 'multi-angle'
            ? {
                id: kind,
                options: {
                  yaw: String(a.yawDegrees),
                  pitch: String(a.pitchDegrees),
                  forward: String(a.forwardAmount),
                  wide: String(a.wideAngle),
                },
              }
            : { id: kind }
      const id = await operation.run({
        prompt: kind === 'enhance' ? instruction : '',
        imageRecipe,
        settings,
      })
      if (id && mounted.current) {
        focusTarget.current = id
        onBusyChange?.(false)
        onClose()
        void flow.fitView({
          nodes: [{ id }],
          maxZoom: flow.getZoom(),
          duration: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 180,
        })
      }
    } catch (reason) {
      if (mounted.current) setError(reason instanceof Error ? reason.message : '生成提交失败')
    } finally {
      pending.current = false
      onBusyChange?.(false)
      if (mounted.current) setBusy(false)
    }
  }
  const locked = busy || operation.frozen || invalid
  const panel = (
    <ProcessingPanel nodeId={nodeId}>
      <fieldset disabled={locked} inert={locked} className="min-h-0 overflow-auto border-0 p-0">
        {kind === 'lighting' ? (
          <Suspense
            fallback={
              <p role="status" className="p-3">
                正在准备打光…
              </p>
            }
          >
            <ImageLightingPanel
              open
              sourceImageUrl={asset?.url ?? ''}
              values={lighting}
              onChange={(value) => {
                if (!locked) setLighting(value)
              }}
              onClose={onClose}
            />
          </Suspense>
        ) : kind === 'enhance' ? (
          <textarea
            aria-label="增强要求"
            placeholder="补充增强要求（可选）"
            value={instruction}
            onChange={(event) => setInstruction(event.target.value)}
            rows={4}
            maxLength={10000}
            className="block w-[480px] max-w-full resize-none border-0 bg-transparent p-3 text-sm text-contrast outline-none placeholder:text-soft focus:outline-none focus-visible:outline-none"
          />
        ) : (
          <MultiAnglePanel
            open
            sourceImageUrl={asset?.url ?? ''}
            {...angle}
            submitting={busy || invalid || !settings}
            onChange={(patch) => setAngle((value) => ({ ...value, ...patch }))}
            onReset={() => setAngle({ ...DEFAULT_IMAGE_ANGLE_VALUES })}
            onClose={onClose}
          />
        )}
      </fieldset>
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1 border-t border-line p-2">
        <RepaintControls
          label={label}
          models={models}
          settings={settings}
          onChange={setSettings}
          ratio={ratio}
          disabled={locked}
        />
        {(!operation.frozen || busy) && (
          <ImageToolGenerateButton
            loading={busy}
            disabled={invalid || !settings}
            onClick={() => void submit()}
            className="size-8 rounded-full bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active disabled:bg-secondary disabled:text-muted-foreground"
          />
        )}
        {operation.frozen && !busy && (
          <Button
            type="button"
            className="min-h-8 rounded-lg bg-contrast/10 px-3"
            onClick={operation.rejected || invalid ? onClose : () => void submit()}
          >
            {operation.rejected || invalid ? '返回画布' : '重试提交'}
          </Button>
        )}
        {locked && (
          <Button
            type="button"
            disabled={busy}
            className="min-h-8 rounded-lg px-3"
            onClick={onClose}
          >
            关闭
          </Button>
        )}
      </div>
      {(error || invalid || !models.length) && (
        <FormError>
          {error || (invalid ? '原图或编辑资格已改变，请关闭后重试' : '暂无可用图片模型')}
        </FormError>
      )}
    </ProcessingPanel>
  )
  return (
    <InlineImageTool
      label={label}
      busy={busy}
      onClose={onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>(
            `.react-flow__node[data-id="${CSS.escape(focusTarget.current)}"]`,
          )
          ?.focus({ preventScroll: true })
      }
    >
      <NodeToolbar
        nodeId={nodeId}
        isVisible
        position={Position.Bottom}
        offset={12}
        style={{ zIndex: 1100 }}
      >
        {panel}
      </NodeToolbar>
    </InlineImageTool>
  )
}

function ProcessingPanel({ nodeId, children }: { nodeId: string; children: ReactNode }) {
  const panelRef = useRef<HTMLElement>(null)
  const reduce = useReducedMotion()
  useImageWorkspaceFit(nodeId, panelRef)
  useEffect(() => {
    const panel = panelRef.current
    if (!panel) return
    let focused = false
    const focus = () => {
      const first = panel.querySelector<HTMLElement>(
        'fieldset button:not(:disabled), fieldset textarea:not(:disabled)',
      )
      if (!focused && first) {
        first.focus({ preventScroll: true })
        focused = true
      }
    }
    const observer = new MutationObserver(focus)
    observer.observe(panel, { childList: true, subtree: true })
    focus()
    return () => observer.disconnect()
  }, [panelRef])
  return (
    <motion.section
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduce ? 0 : 0.16 }}
      ref={panelRef}
      data-canvas-controls
      className="nodrag nopan pointer-events-auto flex max-h-[calc(100dvh-300px)] max-w-[calc(100vw-24px)] flex-col overflow-hidden rounded-2xl border border-line bg-panel text-sm shadow-panel max-[504px]:max-h-[calc(100dvh-360px)]"
    >
      {children}
    </motion.section>
  )
}
