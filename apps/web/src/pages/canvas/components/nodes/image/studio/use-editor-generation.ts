import { modelChoices, selectModel } from '@opengencanvas/client/lib/models/parameters'
import { useContext, useRef, useState } from 'react'
import { useCanvasEditor, PersistenceContext } from '@/pages/canvas/components/context'
import { useCanvasModels } from '@/pages/canvas/hooks/use-canvas-data'
import { createCanvasImageBatch } from '@/services/api/image-generation'
import { imageInput } from '@/pages/canvas/editor/image/generation'
import { imageResultPosition } from '@/pages/canvas/editor/image/result-position'
import { repaintModels, repaintSettings } from '@/pages/canvas/editor/image/repaint/settings'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { ImageGenerationContext } from '../execution-context'
import type { EditorDocument } from './document/use-editor-document'
import type { EditorPersistence } from './document/use-editor-persistence'
import { useNotifications } from '@opengencanvas/ui/components/ui/toast-provider'
export function useEditorGeneration(
  doc: EditorDocument,
  persistence: EditorPersistence,
  close: () => void,
) {
  const toast = useNotifications()
  const editor = useCanvasEditor(),
    save = useContext(PersistenceContext),
    generation = useContext(ImageGenerationContext),
    { catalog } = useCanvasModels(editor)
  const [count, setCount] = useState(1),
    [generationMode, setGenerationMode] = useState<'image' | 'video'>('image'),
    [video, setVideoModel] = useState(''),
    [seconds, setDuration] = useState(0),
    [loading, setLoading] = useState(false),
    lock = useRef(false)
  const videos = catalog.filter(
      (m) =>
        m.kind === 'video' &&
        m.canGenerate &&
        (m.maxImages ?? 0) >= 1 &&
        (m.minImages ?? 0) <= 1 &&
        !(m.minVideos ?? 0),
    ),
    selected = videos.find((m) => m.id === video) ?? videos[0]
  const durationField = selected?.fields.find((f) => f.key === 'duration')
  const options = durationField?.kind === 'choices' ? durationField.options : []
  const durations =
    durationField?.kind === 'range'
      ? Array.from(
          { length: Math.floor((durationField.max - durationField.min) / durationField.step) + 1 },
          (_, index) => durationField.min + index * durationField.step,
        )
      : options.map((o) => Number(o.value)).filter(Number.isFinite)
  const duration = durations.includes(seconds)
    ? seconds
    : Number(durationField?.default ?? durations[0])
  async function handleGenerate() {
    if (lock.current || !save || !generation) return
    const model = generationMode === 'video' ? selected : repaintModels(catalog)[0]
    if (!model) {
      toast.error('暂无支持参考图的模型')
      return
    }
    lock.current = true
    setLoading(true)
    try {
      const sourceId = await persistence.saveForTool()
      if (!sourceId) return
      const state = editor.read(),
        source = state.nodes.find((n) => n.id === sourceId)
      if (!source?.data.result) throw new Error('合成图尚未保存')
      const settings =
        generationMode === 'image'
          ? repaintSettings(model, undefined, source.data.result.width / source.data.result.height)
          : selectModel(undefined, model)
      if (generationMode === 'video' && durationField && durations.includes(duration))
        settings.parameters.duration =
          options.find((o) => Number(o.value) === duration)?.value ?? duration
      const target: CanvasNode = {
        id: crypto.randomUUID(),
        type: generationMode,
        name: generationMode === 'video' ? '视频生成' : '图片生成',
        schemaVersion: 1,
        position: { x: 0, y: 0 },
        data: {
          text: '',
          prompt: doc.prompt,
          generation: settings,
          ...(generationMode === 'image' && count > 1 ? { imageBatch: { count } } : {}),
        },
      }
      target.position = imageResultPosition(source, target, state.nodes, catalog)
      editor.commands.insertNode(target, source.id)
      if (generationMode === 'image' && count > 1) {
        const b = editor.commands.prepareImageBatch(target.id),
          scope = await save.controller.beforeOperation(),
          state = editor.read()
        try {
          const r = await createCanvasImageBatch(
            b.requestId,
            b.nodeIds.map((id) => ({
              ...imageInput(state, state.catalog, id),
              requestId: b.requestId,
              ...scope,
            })),
          )
          for (const t of r.tasks)
            if (t.nodeId)
              editor.images.acceptTask(t.nodeId, t, scope.collaboration?.nodes[t.nodeId])
          editor.commands.setImageBatch(target.id, { count })
          await save.controller.flush()
        } finally {
          close()
        }
      } else {
        await save.controller.flush()
        close()
        await generation.submit(target.id)
      }
    } catch (e) {
      await save.controller.rejectExternalWrite(e)
      toast.error(e instanceof Error ? e.message : '提交失败')
    } finally {
      lock.current = false
      setLoading(false)
    }
  }
  return {
    count: generationMode === 'image' ? count : 1,
    setCount,
    generationMode,
    setGenerationMode,
    videoModels: modelChoices(videos).options,
    videoModel: selected?.id ?? '',
    setVideoModel,
    durations,
    duration,
    setDuration,
    maxCount: generationMode === 'image' ? (repaintModels(catalog)[0]?.maxCanvasOutputs ?? 1) : 1,
    handleGenerate,
    prompt: doc.prompt,
    setPrompt: doc.setPrompt,
    loading: loading || persistence.loading,
  }
}
