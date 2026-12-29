import {
  Canvas,
  Circle,
  FabricText,
  Path,
  PencilBrush,
  Rect,
  controlsUtils,
  loadSVGFromString,
  type FabricObject,
} from 'fabric'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { readMediaAssetBytes } from '@/services/api/media-assets'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { safeVectorSource } from '../../../editor/image/svg-source'
import { ProductionDialog, useProductionTool, canvasBlob, downloadBlob } from './dialog'

export default function VectorEditor(props: ToolWorkspaceProps) {
  const tool = useProductionTool(props)
  const { setError } = tool
  const [host, setHost] = useState<HTMLCanvasElement | null>(null),
    canvas = useRef<Canvas | null>(null)
  const [layers, setLayers] = useState<FabricObject[]>([]),
    [active, setActive] = useState<FabricObject>(),
    [pen, setPen] = useState(false),
    [color, setColor] = useState('#5689f9'),
    [width, setWidth] = useState(3)
  const [source] = useState(tool.node)
  function refresh() {
    const c = canvas.current
    if (!c) return
    setLayers(c.getObjects().slice().reverse())
    setActive(c.getActiveObject())
    c.requestRenderAll()
  }
  async function load(raw: string, c: Canvas) {
    const shapes = await loadSVGFromString(safeVectorSource(raw))
    if (c !== canvas.current) return
    const objects = shapes.objects.filter((v): v is FabricObject => !!v)
    if (!objects.length) throw new Error('未发现可编辑的矢量对象')
    const scale = Math.min(
      640 / (shapes.options.width || 640),
      420 / (shapes.options.height || 420),
    )
    c.clear()
    for (const item of objects) {
      item.set({
        scaleX: item.scaleX * scale,
        scaleY: item.scaleY * scale,
        left: item.left * scale,
        top: item.top * scale,
      })
      c.add(item)
    }
    refresh()
  }
  useEffect(() => {
    if (!host) return
    const c = new Canvas(host, { width: 640, height: 420, preserveObjectStacking: true })
    canvas.current = c
    c.freeDrawingBrush = new PencilBrush(c)
    c.on('selection:created', refresh)
    c.on('selection:updated', refresh)
    c.on('selection:cleared', refresh)
    c.on('path:created', refresh)
    const initial = async () => {
      if (source?.data.authoring?.svg) return load(source.data.authoring.svg, c)
      if (source?.data.result?.contentType === 'image/svg+xml')
        return load(new TextDecoder().decode(await readMediaAssetBytes(source.data.result)), c)
    }
    void initial().catch((e) => setError(e instanceof Error ? e.message : '打开失败'))
    return () => {
      canvas.current = null
      void c.dispose()
    }
  }, [source, setError, host])
  useEffect(() => {
    const c = canvas.current
    if (!c) return
    c.isDrawingMode = pen
    if (c.freeDrawingBrush) {
      c.freeDrawingBrush.color = color
      c.freeDrawingBrush.width = width
    }
  }, [pen, color, width, host])
  function add(item: FabricObject) {
    const c = canvas.current
    if (!c) return
    setPen(false)
    c.add(item)
    c.centerObject(item)
    c.setActiveObject(item)
    refresh()
  }
  function edit(action: (c: Canvas, o: FabricObject) => void) {
    if (!active || !canvas.current) return
    action(canvas.current, active)
    refresh()
  }
  const svg = () => safeVectorSource(canvas.current!.toSVG({ suppressPreamble: true }))
  const png = () => canvasBlob(canvas.current!.toCanvasElement(2))
  return (
    <ProductionDialog {...tool.dialog} title="SVG 矢量编辑器">
      <div className="flex flex-wrap gap-2">
        <label className="flex h-8 cursor-pointer items-center rounded-control bg-field px-2">
          导入 SVG
          <input
            type="file"
            accept=".svg,image/svg+xml"
            className="sr-only"
            onChange={(e) => {
              const file = e.target.files?.[0]
              if (!file) return
              if (file.size > 300000) {
                tool.setError('SVG 文件过大')
                return
              }
              void file
                .text()
                .then((raw) => load(raw, canvas.current!))
                .catch((e) => tool.setError(e.message))
              e.target.value = ''
            }}
          />
        </label>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() => add(new Rect({ width: 160, height: 100, fill: color }))}
        >
          矩形
        </Button>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() => add(new Circle({ radius: 60, fill: color }))}
        >
          圆形
        </Button>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() => add(new FabricText('文字', { fontSize: 32, fill: color }))}
        >
          文字
        </Button>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() =>
            add(
              new Path('M 0 80 Q 100 -70 200 80', { stroke: color, strokeWidth: width, fill: '' }),
            )
          }
        >
          曲线
        </Button>
        <Button variant={pen ? undefined : 'ghost'} className="h-8" onClick={() => setPen(!pen)}>
          {pen ? '结束绘制' : '画笔'}
        </Button>
        <input
          type="color"
          aria-label="颜色"
          value={color}
          onChange={(e) => {
            setColor(e.target.value)
            edit((_, o) => o.set(o instanceof Path ? 'stroke' : 'fill', e.target.value))
          }}
        />
        <input
          type="range"
          min={1}
          max={30}
          aria-label="画笔宽度"
          value={width}
          onChange={(e) => {
            setWidth(+e.target.value)
            edit((_, o) => o.set('strokeWidth', +e.target.value))
          }}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <div className="max-w-full overflow-auto rounded-control bg-white">
          <canvas ref={setHost} />
        </div>
        <aside className="min-w-40 flex-1 space-y-2">
          <p>图层 · {layers.length}</p>
          <div className="max-h-48 overflow-auto">
            {layers.map((o, i) => (
              <button
                type="button"
                key={i}
                className={
                  'block h-8 w-full rounded-control px-2 text-left ' +
                  (o === active ? 'bg-field' : '')
                }
                onClick={() => {
                  setPen(false)
                  canvas.current?.setActiveObject(o)
                  refresh()
                }}
              >
                {layers.length - i} · {o.type}
              </button>
            ))}
          </div>
          {active instanceof FabricText && (
            <input
              className="h-8 w-full rounded-control bg-field px-2"
              aria-label="文字内容"
              value={active.text}
              onChange={(e) => {
                active.set('text', e.target.value)
                refresh()
              }}
            />
          )}
          {active instanceof Path && (
            <Button
              className="h-8"
              variant="ghost"
              onClick={() =>
                edit((_, o) => {
                  o.controls = controlsUtils.createPathControls(active)
                  o.setCoords()
                })
              }
            >
              编辑路径锚点
            </Button>
          )}
          <div className="flex flex-wrap gap-1">
            <Button
              variant="ghost"
              className="h-8"
              disabled={!active}
              onClick={() => edit((c, o) => c.bringObjectForward(o))}
            >
              上移
            </Button>
            <Button
              variant="ghost"
              className="h-8"
              disabled={!active}
              onClick={() => edit((c, o) => c.sendObjectBackwards(o))}
            >
              下移
            </Button>
            <Button
              variant="ghost"
              className="h-8"
              disabled={!active}
              onClick={() =>
                edit((c) => {
                  const items = c.getActiveObjects()
                  c.discardActiveObject()
                  c.remove(...items)
                })
              }
            >
              删除
            </Button>
          </div>
        </aside>
      </div>
      <div className="flex justify-end gap-2">
        <Button
          variant="ghost"
          className="h-8"
          onClick={() => {
            try {
              downloadBlob(new Blob([svg()], { type: 'image/svg+xml' }), 'vector.svg')
            } catch (e) {
              tool.setError(String(e))
            }
          }}
        >
          导出 SVG
        </Button>
        <Button
          variant="ghost"
          className="h-8"
          onClick={() =>
            void png()
              .then((b) => downloadBlob(b, 'vector.png'))
              .catch((e) => tool.setError(e.message))
          }
        >
          导出 PNG
        </Button>
        <Button
          className="h-8"
          disabled={tool.dialog.busy || !layers.length}
          onClick={() =>
            void tool.run(async () => {
              const raw = svg()
              if (
                new TextEncoder().encode(JSON.stringify(raw).replace(/[<>&]/g, '\\u003c')).length >
                105000
              )
                throw new Error('矢量内容超过节点上限，可直接导出 SVG')
              await tool.output(await png(), 'SVG 矢量图', raw)
            })
          }
        >
          保存到画布
        </Button>
      </div>
    </ProductionDialog>
  )
}
