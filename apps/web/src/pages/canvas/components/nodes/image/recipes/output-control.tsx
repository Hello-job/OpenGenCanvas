import { useContext, useRef, useState } from 'react'
import { ArrowUp } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { ErrorToast } from '@opengencanvas/ui/components/ui/toast-provider'
import { Tabs, TabsList, TabsTrigger } from '@opengencanvas/ui/components/ui/beui/tabs'
import { InlineSlider } from '@/components/ui/beui/range-slider-inline'
import {
  PersistenceContext,
  useCanvasEditor,
  useCanvasNodeWritable,
} from '@/pages/canvas/components/context'
import { GenerationCredits } from '@/components/credits/generation-credits'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { useCanvasGenerationPrice } from '@/pages/canvas/hooks/use-canvas-image-data'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { createImageBatchSubmission } from '@/pages/canvas/editor/image/recipes/submit-batch'

export function ImageOutputControl({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    writable = useCanvasNodeWritable(node.id),
    recipe = node.data.imageRecipe,
    out = recipe?.output
  const { catalog } = useCanvasModels(editor)
  const max = catalog.find((m) => m.id === node.data.generation?.modelId)?.maxCanvasOutputs ?? 1
  const change = (output: typeof out) => {
    if (output?.format === 'svg') editor.commands.setImageBatch(node.id, undefined)
    const next = { ...recipe, id: recipe?.id ?? 'custom', output }
    editor.commands.setImageRecipe(
      node.id,
      !output && next.id === 'custom' && !next.camera ? undefined : next,
    )
  }
  const disabled = !writable || !!node.data.imageBatch?.requestId
  const count = node.data.imageBatch?.count ?? 1
  return (
    <fieldset disabled={disabled} className="grid min-w-0 gap-3 border-0 p-0">
      <div className="grid gap-2">
        <span className="font-medium text-soft">输出格式</span>
        <Tabs
          variant="segment"
          value={out?.format ?? 'original'}
          onValueChange={(value) =>
            change(
              value === 'original'
                ? undefined
                : value === 'svg'
                  ? { format: 'svg' }
                  : { format: 'gif', frames: 9, durationMs: 200 },
            )
          }
        >
          <TabsList
            aria-label="输出格式"
            className="grid w-full grid-cols-3 rounded-control bg-surface p-1"
          >
            {[
              ['original', '原图'],
              ['svg', 'SVG'],
              ['gif', 'GIF'],
            ].map(([id, label]) => (
              <TabsTrigger
                key={id}
                value={id}
                disabled={disabled || recipe?.id === 'emotion'}
                className="h-8 px-1 text-sm"
                indicatorClassName="rounded-control bg-surface-hover"
              >
                {label}
              </TabsTrigger>
            ))}
          </TabsList>
        </Tabs>
      </div>
      {out?.format === 'gif' && (
        <>
          <div>
            <InlineSlider
              label="帧数"
              format={(n) => n + ' 帧'}
              min={2}
              max={16}
              step={1}
              value={out.frames ?? 9}
              disabled={disabled}
              onValueChange={(frames) => change({ ...out, frames })}
            />
          </div>
          <div>
            <InlineSlider
              label="每帧时长"
              format={(n) => n + ' ms'}
              min={40}
              max={2000}
              step={10}
              value={out.durationMs ?? 200}
              disabled={disabled}
              onValueChange={(durationMs) => change({ ...out, durationMs })}
            />
          </div>
        </>
      )}
      {out?.format !== 'svg' && (
        <div className="grid gap-2">
          <span className="font-medium text-soft">张数</span>
          <div role="group" aria-label="张数" className="flex flex-wrap gap-1.5">
            {Array.from({ length: max }, (_, i) => i + 1).map((n) => (
              <Button
                key={n}
                variant="ghost"
                size="sm"
                aria-pressed={n === count}
                onClick={() => editor.commands.setImageBatch(node.id, { count: n })}
                className="min-w-10 rounded-control border border-line px-2.5 aria-pressed:border-border-strong aria-pressed:bg-surface-hover"
              >
                {n}
              </Button>
            ))}
          </div>
        </div>
      )}
    </fieldset>
  )
}

export function BatchGenerateButton({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext),
    writable = useCanvasNodeWritable(node.id),
    { catalog } = useCanvasModels(editor)
  const [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    lock = useRef(false),
    submitBatch = useRef<ReturnType<typeof createImageBatchSubmission>>(undefined)
  const { mediaRequestId, rotateRequest, blocked, retryQuote, deferred, cost, estimatedCredits } =
    useCanvasGenerationPrice(editor, node.id, catalog, writable && !busy, {
      count: node.data.imageBatch?.count ?? 1,
    })
  async function submit() {
    if (!save || lock.current || !writable) return
    lock.current = true
    setBusy(true)
    setError('')
    try {
      submitBatch.current ??= createImageBatchSubmission(editor, save.controller)
      await submitBatch.current(node.id, mediaRequestId)
      rotateRequest(crypto.randomUUID())
    } catch (e) {
      await save.controller.rejectExternalWrite(e)
      setError(e instanceof Error ? e.message : '批量生成失败')
    } finally {
      lock.current = false
      setBusy(false)
    }
  }
  return (
    <>
      <div className="ml-auto flex items-center gap-2">
        <GenerationCredits
          amount={estimatedCredits}
          description={cost}
          onRetry={retryQuote}
          deferred={deferred}
        />
        <Button
          variant="brand"
          disabled={!writable || busy || !!blocked}
          title={blocked || '生成 ' + node.data.imageBatch?.count + ' 张'}
          onClick={() => void submit()}
          className="ml-auto flex min-h-8 items-center gap-1 rounded-action px-2"
        >
          <ArrowUp className="size-3.5" />
          {busy ? '提交中' : '生成 ' + node.data.imageBatch?.count + ' 张'}
        </Button>
      </div>
      <ErrorToast message={error} />
    </>
  )
}
