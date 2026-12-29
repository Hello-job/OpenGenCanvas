import { ModelSelectItem } from '@opengencanvas/ui/components/platform/tool-model-picker'
import { modelChoices } from '@opengencanvas/client/lib/models/parameters'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { useEffect, useId, useRef, useState } from 'react'
import { NodeToolbar, Position } from '@xyflow/react'
import {
  Layers3,
  Plus,
  Redo2,
  RotateCcw,
  SlidersHorizontal,
  Sparkles,
  Undo2,
  X,
} from 'lucide-react'
import { InlineImageTool } from '@/pages/canvas/components/tools/inline-image-tool'
import { ModelIcon } from '@opengencanvas/ui/components/icons/model-icon'
import type { ToolWorkspaceProps } from '@/pages/canvas/components/tools/workspace-context'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import {
  Select,
  SelectTrigger,
  SelectContent,
  SelectItem,
} from '@opengencanvas/ui/components/ui/beui/select'
import * as Popover from '@opengencanvas/ui/components/ui/beui/popover'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useImageWorkspaceFit } from '@/pages/canvas/hooks/use-image-workspace-fit'
import { useImageOperation } from '@/pages/canvas/hooks/use-image-operation'
import { repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import {
  initialExpandFrame,
  validExpandFrame,
  expandAspect,
} from '@/pages/canvas/editor/image/expand/geometry'
import type { ImageOperation } from '@/pages/canvas/editor/image/operations'
import { LayerSelection } from './layers/selection'
import { SelectionPreview } from './layers/selection-preview'
import { ImageGenerationOptions } from './generation-options'
import { ExpandPreview } from './expand/preview'

export function ImageOperationWorkspace(
  props: ToolWorkspaceProps & { kind: ImageOperation['kind'] },
) {
  const state = useImageOperation(props, props.kind)
  const source = state.asset ?? { width: 1, height: 1, id: '', url: '' }
  const selectedModel = state.models.find((m) => m.id === state.settings?.modelId)
  const { options, selectedLabel } = modelChoices(state.models, selectedModel)
  const [frame, setFrame] = useState(() => initialExpandFrame(source)),
    [aspect, setAspect] = useState('free')
  const [requestedCount, setCount] = useState(1)
  const maxCount = selectedModel?.maxCanvasOutputs ?? 1
  const count = Math.min(requestedCount, maxCount)
  const resolution = selectedModel?.fields.find(
    (field) => field.kind === 'choices' && ['resolution', 'size'].includes(field.key),
  )
  const [instruction, setInstruction] = useState(''),
    [boxes, setBoxes] = useState<number[][]>([])
  const [undos, setUndos] = useState<number[][][]>([]),
    [redos, setRedos] = useState<number[][][]>([])
  const fieldId = useId(),
    panel = useRef<HTMLElement>(null)
  useImageWorkspaceFit(props.nodeId, panel)
  const valid =
    props.kind === 'expand'
      ? validExpandFrame(frame, source)
      : source.width * source.height >= 262144 && source.width * source.height <= 36000000
  const run = () =>
    void state.submit(
      instruction.trim(),
      {
        kind: props.kind,
        sourceAssetId: source.id,
        ...(props.kind === 'expand' ? { frame } : {}),
        ...(props.kind === 'layers' && boxes.length ? { selections: boxes } : {}),
      },
      props.kind === 'expand' ? count : 1,
    )
  const auto = useRef(false)
  useEffect(() => {
    if (props.kind !== 'cutout' || props.options?.confirmCutout || auto.current) return
    if (!valid || !state.settings || state.locked) return
    auto.current = true
    if (state.models.length === 1)
      void state.submit('', { kind: 'cutout', sourceAssetId: source.id })
  }, [props.kind, props.options?.confirmCutout, valid, state, source.id])
  const error =
    state.error ||
    (state.invalid
      ? '原图或编辑资格已改变，请关闭后重试'
      : !valid
        ? '图片或选区尺寸不符合要求，请调整选区或更换图片'
        : !state.models.length
          ? '暂无支持此操作的已启用模型'
          : '')
  const blocked =
    state.busy || !valid || !state.settings || state.invalid || state.operation.rejected
  function remember() {
    setUndos((list) => [...list.slice(-39), boxes])
    setRedos([])
  }
  function undo() {
    if (!undos.length) return
    setRedos((list) => [...list, boxes])
    setBoxes(undos.at(-1)!)
    setUndos((list) => list.slice(0, -1))
  }
  function redo() {
    if (!redos.length) return
    setUndos((list) => [...list, boxes])
    setBoxes(redos.at(-1)!)
    setRedos((list) => list.slice(0, -1))
  }
  const modelPicker = (
    <Select
      value={selectedModel?.id ?? ''}
      disabled={state.locked}
      onValueChange={(id) => {
        const model = state.models.find((m) => m.id === id)
        if (model)
          state.setSettings(repaintSettings(model, state.settings, source.width / source.height))
      }}
    >
      <SelectTrigger
        aria-label={state.label + '模型'}
        className="h-8 max-w-48 border-0 bg-transparent px-2"
      >
        <ModelIcon model={selectedModel} />
        <span className="truncate">{selectedLabel || '选择模型'}</span>
      </SelectTrigger>
      <SelectContent data-canvas-controls className="z-[155]">
        {options.map((option) => (
          <ModelSelectItem key={option.item.id} option={option} />
        ))}
      </SelectContent>
    </Select>
  )
  const generationOptions = (
    <ImageGenerationOptions
      resolution={String((resolution && state.settings?.parameters[resolution.key]) || '')}
      resolutions={
        resolution?.kind === 'choices'
          ? resolution.options.map((option) => String(option.value))
          : []
      }
      count={count}
      counts={
        props.kind === 'expand' ? Array.from({ length: maxCount }, (_, index) => index + 1) : []
      }
      countSuffix="x"
      disabled={state.locked}
      onCountChange={setCount}
      onResolutionChange={(value) => {
        if (resolution?.kind !== 'choices' || !state.settings) return
        const option = resolution.options.find((option) => String(option.value) === value)
        if (option)
          state.setSettings({
            ...state.settings,
            parameters: { ...state.settings.parameters, [resolution.key]: option.value },
          })
      }}
    />
  )
  const close = (
    <Button
      variant="ghost"
      size="icon"
      aria-label={'关闭' + state.label}
      disabled={state.busy}
      className="size-8"
      onClick={props.onClose}
    >
      <X className="size-3.5" />
    </Button>
  )
  const go = (
    <Button variant="brand" size="sm" disabled={blocked} onClick={run}>
      {props.kind === 'layers' && <Sparkles className="size-3.5" />}
      {state.busy
        ? '提交中'
        : state.operation.frozen
          ? '重试提交'
          : props.kind === 'layers'
            ? boxes.length
              ? '拆分为 ' + (boxes.length + 1) + ' 个图层'
              : '自动分层'
            : state.label}
    </Button>
  )
  return (
    <InlineImageTool
      label={state.label}
      busy={state.busy}
      onClose={props.onClose}
      restoreFocus={() =>
        document
          .querySelector<HTMLElement>(
            '.react-flow__node[data-id="' + CSS.escape(props.nodeId) + '"]',
          )
          ?.focus({ preventScroll: true })
      }
    >
      {props.kind === 'layers' && (
        <>
          <LayerSelection
            nodeId={props.nodeId}
            ratio={source.width / source.height}
            boxes={boxes}
            disabled={state.locked}
            onBegin={remember}
            onChange={setBoxes}
          />
          <NodeToolbar nodeId={props.nodeId} isVisible position={Position.Top} offset={38}>
            <div
              data-canvas-controls
              className="nodrag nopan flex items-center gap-2 rounded-dialog border border-line bg-surface px-2 py-1 text-sm text-foreground shadow-panel"
            >
              {close}
              <Layers3 className="size-3.5" />
              <span>图层分离</span>
              <Button
                variant="ghost"
                size="icon"
                disabled={state.locked || !undos.length}
                aria-label="撤销选区"
                onClick={undo}
              >
                <Undo2 className="size-3.5" />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                disabled={state.locked || !redos.length}
                aria-label="重做选区"
                onClick={redo}
              >
                <Redo2 className="size-3.5" />
              </Button>
            </div>
          </NodeToolbar>
        </>
      )}
      {props.kind === 'expand' && (
        <ExpandPreview
          nodeId={props.nodeId}
          url={source.url}
          source={source}
          frame={frame}
          disabled={state.locked || !valid}
          onChange={(next) => {
            setAspect('free')
            setFrame(next)
          }}
        />
      )}
      <NodeToolbar nodeId={props.nodeId} isVisible position={Position.Bottom} offset={12}>
        <section
          ref={panel}
          data-canvas-controls
          className="nodrag nopan nowheel pointer-events-auto max-w-[calc(100vw-24px)] rounded-dialog border border-line bg-panel text-sm text-foreground shadow-panel"
        >
          {props.kind === 'layers' ? (
            <div className="w-[min(480px,calc(100vw-24px))] space-y-3 p-4">
              <div className="flex items-center gap-2">
                <Layers3 className="size-3.5" />
                <label htmlFor={fieldId} className="font-medium">
                  图层分离
                </label>
                <Button
                  variant="ghost"
                  size="icon"
                  className="ml-auto size-8"
                  disabled={state.locked || boxes.length >= 16}
                  aria-label="添加选区"
                  title="添加选区"
                  onClick={() => {
                    remember()
                    setBoxes((b) => [...b, [250, 250, 750, 750]])
                  }}
                >
                  <Plus className="size-3.5" />
                </Button>
              </div>
              {!!boxes.length && (
                <fieldset disabled={state.locked} className="flex flex-wrap gap-2">
                  {boxes.map((box, i) => (
                    <SelectionPreview
                      key={i}
                      box={box}
                      url={source.url}
                      ratio={source.width / source.height}
                      label={'选区 ' + (i + 1)}
                      onRemove={() => {
                        remember()
                        setBoxes(boxes.filter((_, j) => i !== j))
                      }}
                    />
                  ))}
                </fieldset>
              )}
              <div className="rounded-control border border-line bg-field">
                <textarea
                  id={fieldId}
                  disabled={state.locked}
                  value={instruction}
                  placeholder="描述要分离的图层"
                  onChange={(e) => setInstruction(e.target.value)}
                  maxLength={200}
                  rows={2}
                  className="block w-full resize-none bg-transparent px-3 pt-2 text-sm outline-none"
                />
                <div className="px-3 pb-2 text-right text-sm text-soft tabular-nums">
                  {instruction.length}/200
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-2">
                <span className="mr-auto">{modelPicker}</span>
                {generationOptions}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={state.busy}
                  onClick={props.onClose}
                  className="min-w-20"
                >
                  取消
                </Button>
                {go}
              </div>
            </div>
          ) : props.kind === 'expand' ? (
            <div className="flex max-w-full flex-wrap items-center justify-center gap-2 px-2 py-1.5">
              {close}
              <Select
                value={aspect}
                disabled={state.locked}
                onValueChange={(value) => {
                  if (value === 'free') setAspect(value)
                  else {
                    const ratio =
                      value === 'original'
                        ? source.width / source.height
                        : value
                            .split(':')
                            .map(Number)
                            .reduce((w, h) => w / h)
                    const next = expandAspect(frame, source, ratio)
                    if (next !== frame) {
                      setAspect(value)
                      setFrame(next)
                    }
                  }
                }}
              >
                <SelectTrigger
                  aria-label="扩图比例"
                  className="h-8 min-w-24 rounded-control bg-field"
                >
                  {aspect === 'free' ? '自由比例' : aspect === 'original' ? '原图比例' : aspect}
                </SelectTrigger>
                <SelectContent data-canvas-controls>
                  {['original', '1:1', '4:3', '3:4', '16:9', '9:16', 'free'].map((v) => (
                    <SelectItem key={v} value={v} label={v}>
                      {v === 'free' ? '自由比例' : v === 'original' ? '原图比例' : v}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Popover.Root>
                <Popover.Trigger asChild>
                  <Button
                    disabled={state.locked}
                    variant="ghost"
                    size="sm"
                    aria-label="扩图尺寸"
                    className="text-soft tabular-nums"
                  >
                    {frame.width} × {frame.height}
                  </Button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    data-canvas-controls
                    side="top"
                    cornerRadius={12}
                    className="z-[148] grid max-w-72 gap-2 rounded-dialog border border-line bg-popover p-3"
                  >
                    {(['width', 'height'] as const).map((key) => (
                      <label key={key} className="flex items-center gap-2">
                        {key === 'width' ? '宽度' : '高度'}
                        <Input
                          type="number"
                          value={frame[key]}
                          min={source[key]}
                          max={4096}
                          onChange={(e) => {
                            const value = Number(e.target.value)
                            setAspect('free')
                            setFrame((f) => ({
                              ...f,
                              [key]: value,
                              [key === 'width' ? 'x' : 'y']: Math.max(
                                0,
                                Math.min(key === 'width' ? f.x : f.y, value - source[key]),
                              ),
                            }))
                          }}
                        />
                      </label>
                    ))}
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        setFrame(initialExpandFrame(source))
                        setAspect('free')
                      }}
                    >
                      <RotateCcw className="size-3.5" />
                      重置
                    </Button>
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              {generationOptions}
              {modelPicker}
              <Popover.Root>
                <Popover.Trigger asChild>
                  <Button variant="ghost" size="icon" aria-label="扩图要求" disabled={state.locked}>
                    <SlidersHorizontal className="size-3.5" />
                  </Button>
                </Popover.Trigger>
                <Popover.Portal>
                  <Popover.Content
                    data-canvas-controls
                    side="top"
                    cornerRadius={12}
                    className="z-[148] rounded-dialog border border-line bg-popover p-2"
                  >
                    <textarea
                      aria-label="扩图要求"
                      placeholder="补充要求"
                      className="w-64 resize-none bg-transparent p-1 outline-none"
                      value={instruction}
                      maxLength={9000}
                      onChange={(e) => setInstruction(e.target.value)}
                    />
                  </Popover.Content>
                </Popover.Portal>
              </Popover.Root>
              {go}
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2 px-2 py-1.5">
              {close}
              {modelPicker}
              {generationOptions}
              {go}
            </div>
          )}
          {error && <FormError>{error}</FormError>}
        </section>
      </NodeToolbar>
    </InlineImageTool>
  )
}
