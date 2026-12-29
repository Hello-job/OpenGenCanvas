import { useContext, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { useStore } from 'zustand'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { selectModel, type ModelTemplate } from '@opengencanvas/client/lib/models/parameters'
import { quoteGroup } from '../../groups/execute-group'
import { ImageGenerationContext } from '../image/execution-context'
import { imageResultPosition } from '../../../editor/image/result-position'
import { imageInput } from '../../../editor/image/generation'
import type { CanvasNode } from '../../../editor/document'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { ProductionDialog, useProductionTool } from './dialog'

function scaleField(m: ModelTemplate, target: number, ratio: number) {
  const field = m.fields.find((f) => f.key === 'resolution' || f.key === 'size')
  if (!field || field.kind !== 'choices') return
  const matches = field.options.flatMap((o) => {
    const size = String(o.value)
    if (size.toLowerCase() === target / 1024 + 'k') return [{ value: o.value, delta: 0 }]
    const [w, h] = size.split('x').map(Number)
    return Math.max(w, h) === target ? [{ value: o.value, delta: Math.abs(ratio - w / h) }] : []
  })
  const best = matches.sort((a, b) => a.delta - b.delta)[0]
  if (best && best.delta < 0.04) return { key: field.key, value: best.value }
}

export function Makeup(props: ToolWorkspaceProps) {
  const tool = useProductionTool(props)
  return (
    <ProductionDialog {...tool.dialog} title="妆容迁移">
      <ImageRemix {...props} />
    </ProductionDialog>
  )
}
export function ImageRemix(props: ToolWorkspaceProps & { target?: number }) {
  const tool = useProductionTool(props),
    editor = tool.editor
  const execution = useContext(ImageGenerationContext)
  const [reference, setRef] = useState(''),
    [choice, setChoice] = useState(''),
    [style, setStyle] = useState('自然裸妆')
  const sources = useStore(editor.document, (s) => s.nodes)
  const { catalog, scopeId, edges } = editor.read(),
    node = tool.node,
    asset = node?.data.result
  const target = props.target
  const models = catalog.filter(
    (m) =>
      m.kind === 'image' &&
      m.canGenerate &&
      (m.maxImages ?? 0) >= (reference ? 2 : 1) &&
      (!target || !!scaleField(m, target, (asset?.width ?? 1) / (asset?.height ?? 1))),
  )
  const model = models.find((m) => m.id === choice) ?? models[0]
  const input = sources.find((n) => n.id === reference)
  const [id] = useState(() => crypto.randomUUID())
  function prepare() {
    if (!node || !asset || !model || !scopeId) throw new Error('无兼容图生图模型')
    const generation = selectModel(undefined, model)
    if (target) {
      const field = scaleField(model, target, asset.width / asset.height)
      if (!field) throw new Error('模型不支持此尺寸')
      generation.parameters[field.key] = field.value
      const ratio = model.fields.find((f) => f.key === 'ratio')
      if (ratio?.kind === 'choices') {
        const value = ratio.options.find((o) => {
          const [w, h] = String(o.value).split(':').map(Number)
          return Math.abs(w / h - asset.width / asset.height) < 0.04
        })
        if (value) generation.parameters.ratio = value.value
      }
    }
    const prompt = target
      ? '将原图精细放大至长边 ' +
        target +
        ' 像素，保持画面比例、构图、色彩、文字和人物身份，修复压缩噪点，保留真实纹理。'
      : (input ? '将第二张图的妆容风格迁移到第一张图。' : '为第一张图的人物添加' + style + '。') +
        '仅改变妆容，保留原人物的五官、肤色、表情、发型、服饰和背景。'
    const out: CanvasNode = {
      id,
      name: target ? 'AI 超分辨率' : '妆容迁移',
      type: 'image',
      schemaVersion: 1,
      position: node.position,
      data: { text: '', prompt, generation },
    }
    out.position = imageResultPosition(node, out, sources, catalog)
    const wires = [node, ...(input ? [input] : [])].map((n, order) => ({
      id: crypto.randomUUID(),
      source: n.id,
      target: id,
      order,
    }))
    const doc = { nodes: [...sources, out], edges: [...edges, ...wires] }
    imageInput(doc, catalog, id)
    return { out, wires, doc }
  }
  const quote = useQuery({
    queryKey: [
      'image-remix',
      scopeId,
      model?.id,
      model?.revision,
      asset?.id,
      input?.data.result?.id,
      target,
      style,
    ],
    enabled: !!scopeId && !!model,
    queryFn: ({ signal }) => quoteGroup(prepare().doc, [id], catalog, scopeId!, signal),
    retry: false,
  })
  return (
    <div className="flex flex-wrap items-center gap-2 rounded-control bg-field p-2 text-sm">
      {target ? (
        <span>AI 超分辨率</span>
      ) : (
        <>
          {asset && (
            <img className="size-20 rounded-control object-cover" src={asset.url} alt="原图" />
          )}
          {input?.data.result && (
            <img
              className="size-20 rounded-control object-cover"
              src={input.data.result.url}
              alt="妆容参考"
            />
          )}
          <select
            className="h-8 max-w-44 rounded-control bg-panel px-2"
            aria-label="参考妆容"
            value={reference}
            onChange={(e) => setRef(e.target.value)}
          >
            <option value="">使用预设</option>
            {sources
              .filter(
                (n) =>
                  n.type === 'image' &&
                  n.data.result &&
                  n.data.result.id !== asset?.id &&
                  !n.data.layerComposition,
              )
              .map((n) => (
                <option key={n.id} value={n.id}>
                  {n.name}
                </option>
              ))}
          </select>
          {!reference && (
            <select
              className="h-8 rounded-control bg-panel px-2"
              aria-label="妆容风格"
              value={style}
              onChange={(e) => setStyle(e.target.value)}
            >
              {['自然裸妆', '复古红唇', '烟熏眼妆', '清透桃花妆'].map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          )}
        </>
      )}
      {!model ? (
        <span>暂无支持此输入和尺寸的模型</span>
      ) : (
        <>
          <select
            className="h-8 max-w-48 rounded-control bg-panel px-2"
            aria-label="生成模型"
            value={model.id}
            onChange={(e) => setChoice(e.target.value)}
          >
            {models.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          <span>{quote.data ?? (quote.isError ? quote.error.message : '估价中…')}</span>
          <Button
            variant="brand"
            className="h-8"
            disabled={!execution || tool.dialog.busy || !quote.data}
            onClick={() =>
              void tool.run(async () => {
                tool.check()
                const { out, wires } = prepare()
                editor.commands.insertGraph({ nodes: [out], edges: wires }, id)
                await tool.save!.controller.flush()
                await execution!.submit(id)
              })
            }
          >
            生成新节点
          </Button>
        </>
      )}
      {tool.dialog.error && <span role="alert">{tool.dialog.error}</span>}
    </div>
  )
}
