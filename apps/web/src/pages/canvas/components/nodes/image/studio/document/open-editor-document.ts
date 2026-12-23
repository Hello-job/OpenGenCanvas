import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { EditorElement, EditorHistoryEntry, ImageElement } from './types'
import { DEFAULT_CANVAS } from './canvas-presets'
export async function openEditorDocument(
  editor: CanvasEditor,
  id: string,
  loadImage: (url: string) => Promise<HTMLImageElement>,
): Promise<EditorHistoryEntry & { prompt: string }> {
  const { nodes, edges } = editor.read(),
    n = nodes.find((v) => v.id === id)
  if (!n) throw new Error('编辑器节点已删除')
  const d = n.data.imageEditor
  if (d)
    return {
      canvasSize: { width: d.width, height: d.height },
      aspect: d.aspect,
      background: d.background,
      prompt: n.data.prompt,
      elements: d.elements.map(
        ({ assetId, ...el }) =>
          (el.type === 'image'
            ? { ...el, url: '/api/v1/image-assets/' + assetId }
            : el) as EditorElement,
      ),
    }
  const sources = n.data.result
    ? [n.data.result]
    : edges
        .filter((e) => e.target === id)
        .flatMap(
          (e) => nodes.find((v) => v.id === e.source && v.type === 'image')?.data.result ?? [],
        )
  const first = sources[0],
    size = first ? { width: first.width, height: first.height } : DEFAULT_CANVAS
  const scale = Math.min(1, 8192 / Math.max(size.width, size.height)),
    canvasSize = { width: Math.round(size.width * scale), height: Math.round(size.height * scale) }
  const elements = await Promise.all(
    sources.map(async (a): Promise<ImageElement> => {
      await loadImage(a.url)
      const fit = Math.min(canvasSize.width / a.width, canvasSize.height / a.height)
      const w = a.width * fit,
        h = a.height * fit
      return {
        id: crypto.randomUUID(),
        type: 'image',
        url: a.url,
        x: (canvasSize.width - w) / 2,
        y: (canvasSize.height - h) / 2,
        width: w,
        height: h,
        stroke: 'transparent',
        strokeWidth: 0,
      }
    }),
  )
  return { canvasSize, aspect: 'custom', background: '#ffffff', prompt: n.data.prompt, elements }
}
