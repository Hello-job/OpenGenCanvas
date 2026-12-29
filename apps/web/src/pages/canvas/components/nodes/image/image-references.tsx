import { useContext, useState } from 'react'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { FileText } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { FormError } from '@opengencanvas/ui/components/ui/form-error'
import { validValue } from '@opengencanvas/client/lib/models/parameters'
import { extractCanvasPDF, uploadCanvasMedia } from '@/services/api/media-assets'
import { useCanvasModels } from '../../../hooks/use-canvas-data'
import { PersistenceContext, useCanvasEditor, useCanvasNodeWritable } from '../../context'
import { textDataFits } from '../../../editor/nodes/text-document'
import type { CanvasNode } from '../../../editor/document'

export function ImageReferences({ node }: { node: CanvasNode }) {
  const editor = useCanvasEditor(),
    persistence = useContext(PersistenceContext)
  const writable = useCanvasNodeWritable(node.id)
  const { catalog } = useCanvasModels(editor)
  const model = catalog.find((m) => m.id === node.data.generation?.modelId)
  const size = model?.fields.find(
    (f) =>
      f.key === 'size' &&
      f.kind === 'choices' &&
      f.options.length === 46 &&
      f.options[0]?.imageSize,
  )
  const mask = model?.fields.some((f) => f.key === 'useMask')
  const [value, setValue] = useState(''),
    [url, setURL] = useState(''),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [open, setOpen] = useState(false)
  async function add(input: File | string) {
    if (!persistence || busy || !writable) return
    const state = editor.read()
    setBusy(true)
    setError('')
    try {
      const pdf = typeof input !== 'string' && /\.pdf$/i.test(input.name)
      const child: CanvasNode = {
        type: pdf ? 'text' : 'image',
        schemaVersion: 1,
        id: crypto.randomUUID(),
        name: pdf && typeof input !== 'string' ? input.name.slice(0, 200) : 'PNG 蒙版',
        position: { x: node.position.x - 440, y: node.position.y - 220 },
        data: { text: '', prompt: '' },
      }
      if (pdf && typeof input !== 'string') {
        child.data.text = await extractCanvasPDF(input)
        if (!textDataFits(child.data)) throw new Error('提取的文字超过节点上限，请拆分 PDF')
      } else {
        const refs = state.edges
          .filter((e) => e.target === node.id && !e.derived)
          .sort((a, b) => a.order - b.order)
          .flatMap((e) => state.nodes.filter((n) => n.id === e.source && n.type === 'image'))
        const first = refs[0]?.data.result
        if (!first) throw new Error('请先连接待编辑的图片')
        if (refs.length >= (model?.maxImages ?? 0)) throw new Error('参考图数量已达上限')
        let blob: Blob
        if (typeof input === 'string') {
          const address = new URL(input)
          if (address.protocol !== 'https:' || address.username || address.password)
            throw new Error('请填写 HTTPS 图片地址')
          const response = await fetch(address, {
            credentials: 'omit',
            referrerPolicy: 'no-referrer',
            redirect: 'error',
            signal: AbortSignal.timeout(20000),
          })
          if (!response.ok || Number(response.headers.get('Content-Length')) > 30 * 1024 * 1024)
            throw new Error('无法读取远程蒙版，请改用本地 PNG')
          blob = await response.blob()
        } else blob = input
        if (blob.type !== 'image/png' || blob.size > 30 * 1024 * 1024)
          throw new Error('请使用 30 MB 以内的透明 PNG')
        const image = await createImageBitmap(blob)
        try {
          if (image.width !== first.width || image.height !== first.height)
            throw new Error('蒙版尺寸必须与第一张参考图片相同')
          const canvas = document.createElement('canvas')
          canvas.width = image.width
          canvas.height = image.height
          const ctx = canvas.getContext('2d')!
          ctx.drawImage(image, 0, 0)
          const data = ctx.getImageData(0, 0, image.width, image.height).data
          let transparent = false
          for (let i = 3; i < data.length; i += 4)
            if (data[i] === 0) {
              transparent = true
              break
            }
          if (!transparent) throw new Error('蒙版须包含完全透明的待编辑区域')
        } finally {
          image.close()
        }
        child.data.result = await uploadCanvasMedia(
          {
            ...(await persistence.controller.beforeOperation()),
            kind: 'image',
            requestId: crypto.randomUUID(),
            purpose: 'upload',
          },
          blob,
        )
      }
      const latest = editor.read()
      if (
        latest.hydration !== state.hydration ||
        !editor.canEditNode(node.id) ||
        !latest.nodes.some((n) => n.id === node.id)
      )
        throw new Error('节点已改变')
      editor.commands.insertGraph(
        {
          nodes: [child],
          edges: [
            {
              id: crypto.randomUUID(),
              source: child.id,
              target: node.id,
              order:
                1 +
                Math.max(
                  -1,
                  ...latest.edges.filter((e) => e.target === node.id).map((e) => e.order),
                ),
            },
          ],
        },
        node.id,
      )
      if (!pdf) editor.commands.setParameter(node.id, 'useMask', true)
      setURL('')
      await persistence.controller.flush()
    } catch (e) {
      setError(e instanceof Error ? e.message : '添加参考失败')
    } finally {
      setBusy(false)
    }
  }
  if (!writable) return null
  return (
    <div className="min-w-0 space-y-1 text-sm">
      <div className="flex flex-wrap items-center gap-2">
        <label className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-md border border-contrast/10 px-2 text-xs text-contrast/65 focus-within:ring-1 focus-within:ring-ring hover:bg-accent hover:text-contrast">
          <FileText size={14} aria-hidden />
          引用 PDF 文字
          <input
            type="file"
            className="sr-only"
            disabled={busy}
            accept=".pdf"
            onChange={(e) => {
              const f = e.target.files?.[0]
              if (f) void add(f)
              e.target.value = ''
            }}
          />
        </label>
        {(mask || size) && (
          <Button
            className="h-7 px-1.5 text-xs"
            variant="ghost"
            aria-expanded={open}
            onClick={() => setOpen(!open)}
          >
            {open ? '收起' : '尺寸与蒙版'}
          </Button>
        )}
        {busy && <span>添加中…</span>}
      </div>
      {open && size && (
        <div className="flex gap-2">
          <Input
            className="h-8 min-w-0 flex-1 px-2"
            aria-label="自定义像素尺寸"
            placeholder={String(node.data.generation?.parameters.size ?? '1536x864')}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
          <Button
            className="h-8"
            variant="ghost"
            onClick={() => {
              const normalized = value.replace(/[ ×X]/g, (c) => (c === ' ' ? '' : 'x'))
              if (!validValue(size, normalized)) {
                setError(
                  '宽高须为 16 的倍数，最长边 3840，比例在 1:3 到 3:1 之间，总像素 655360–8294400',
                )
                return
              }
              editor.commands.setParameter(node.id, 'size', normalized)
              setError('')
            }}
          >
            应用尺寸
          </Button>
        </div>
      )}
      {open && mask && (
        <div className="flex flex-wrap items-center gap-2">
          <label className="cursor-pointer">
            本地蒙版
            <input
              className="sr-only"
              accept="image/png"
              type="file"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0]
                if (f) void add(f)
                e.target.value = ''
              }}
            />
          </label>
          <Input
            className="h-8 min-w-0 flex-1 px-2"
            value={url}
            onChange={(e) => setURL(e.target.value)}
            placeholder="HTTPS 蒙版图片地址"
          />
          <Button
            className="h-8"
            variant="ghost"
            disabled={!url || busy}
            onClick={() => void add(url)}
          >
            添加蒙版
          </Button>
          <p>使用最后一张参考图作为蒙版。透明区域将被重绘。</p>
        </div>
      )}
      {error && <FormError>{error}</FormError>}
    </div>
  )
}
