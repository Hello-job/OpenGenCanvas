import { replaceEqualDeep } from '@tanstack/react-query'
import type { CanvasEditor } from '@/pages/canvas/editor/editor'
import type { CanvasSaveController } from '@/pages/canvas/editor/save-controller'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import { modelIssues, type GenerationSettings } from '@opengencanvas/client/lib/models/parameters'
import { createImageBatchSubmission } from './recipes/submit-batch'
import { imageInput } from './generation'
import { imageResultPosition } from './result-position'
import { repaintModels } from './repaint/settings'
import { APIError } from '@opengencanvas/client/services/api/auth'
import type { ImageTask, ImageTaskInput } from '@opengencanvas/client/types/image-generation'
import { operationModels, type ImageOperation } from './operations'

// Retry the same saved result nodes and task inputs after an unknown response.
type ImageRecipe = NonNullable<CanvasNode['data']['imageRecipe']>
export function createImageToolOperation(
  editor: CanvasEditor,
  persistence: Pick<CanvasSaveController, 'beforeOperation' | 'flush' | 'rejectExternalWrite'>,
  target: { nodeId: string; assetId: string; hydration: number },
  generate: (input: ImageTaskInput) => Promise<ImageTask>,
  label: string,
) {
  const nodeId = crypto.randomUUID()
  const submitBatch = createImageBatchSubmission(editor, persistence)
  let prepared:
    | {
        prompt: string
        count: number
        settings: GenerationSettings
        imageOperation?: ImageOperation
        imageRecipe?: ImageRecipe
      }
    | undefined
  let input: ImageTaskInput | undefined
  let accepted = false,
    running = false,
    disposed = false,
    rejected = false
  const access = () => {
    const state = editor.read()
    if (disposed || !state.writable || state.hydration !== target.hydration)
      throw new Error('画布编辑资格已改变，请重新打开工具')
    const source = state.nodes.find((node) => node.id === target.nodeId)
    if (source?.type !== 'image' || source.data.result?.id !== target.assetId)
      throw new Error('原图已改变或删除，请重新打开工具')
    return source
  }
  const result = () => {
    access()
    const node = editor.read().nodes.find((value) => value.id === nodeId)
    if (
      !node ||
      node.data.prompt !== prepared?.prompt ||
      replaceEqualDeep(prepared?.imageRecipe, node.data.imageRecipe) !== prepared?.imageRecipe ||
      replaceEqualDeep(prepared?.settings, node.data.generation) !== prepared?.settings ||
      replaceEqualDeep(prepared?.imageOperation, node.data.imageOperation) !==
        prepared?.imageOperation ||
      !editor.read().edges.some((edge) => edge.source === target.nodeId && edge.target === nodeId)
    )
      throw new Error('结果节点或输入已改变，请返回画布核对')
  }
  return {
    nodeId,
    get frozen() {
      return !!prepared
    },
    get rejected() {
      return rejected
    },
    activate() {
      disposed = false
    },
    dispose() {
      disposed = true
    },
    async run(draft: {
      prompt: string
      count?: number
      settings?: GenerationSettings
      imageOperation?: ImageOperation
      imageRecipe?: ImageRecipe
    }) {
      if (running) return undefined
      running = true
      try {
        const source = access()
        if (rejected) throw new Error('请求被拒绝，请返回画布修改结果节点后生成')
        if (!prepared) {
          const state = editor.read(),
            settings = draft.settings
          const candidates = draft.imageOperation
            ? operationModels(state.catalog, draft.imageOperation.kind)
            : repaintModels(state.catalog)
          const model = candidates.find((item) => item.id === settings?.modelId)
          if (
            !settings ||
            model?.kind !== 'image' ||
            !model.canGenerate ||
            modelIssues(model, settings).length
          )
            throw new Error('请选择可用的图片模型并检查参数')
          const count = draft.count ?? 1
          if (
            !Number.isInteger(count) ||
            count < 1 ||
            count > (model.maxCanvasOutputs ?? 1) ||
            (count > 1 && draft.imageOperation?.kind !== 'expand')
          )
            throw new Error('不支持该生成数量')
          const prompt = draft.prompt.trim()
          if (
            (!prompt && !draft.imageRecipe && !draft.imageOperation) ||
            [...prompt].length > 10000
          )
            throw new Error('提示词为空或超过 10000 字')
          if (state.nodes.length >= 1000 || state.edges.length >= 4000)
            throw new Error('画布节点或连线数量已达上限')
          await persistence.beforeOperation()
          access()
          prepared = {
            count,
            prompt,
            imageRecipe:
              draft.imageRecipe ??
              (draft.imageOperation ? { id: draft.imageOperation.kind } : undefined),
            settings: structuredClone(settings),
            ...(draft.imageOperation
              ? { imageOperation: structuredClone(draft.imageOperation) }
              : {}),
          }
          const node: CanvasNode = {
            id: nodeId,
            type: 'image',
            schemaVersion: 1,
            name: `${label}-${source.name}`.slice(0, 200),
            position: { x: 0, y: 0 },
            data: {
              text: '',
              ...(count > 1 ? { imageBatch: { count } } : {}),
              imageRecipe: prepared.imageRecipe,
              prompt,
              generation: structuredClone(settings),
              ...(prepared.imageOperation ? { imageOperation: prepared.imageOperation } : {}),
            },
          }
          node.position = imageResultPosition(source, node, editor.read().nodes, state.catalog)
          editor.commands.insertNode(node, source.id)
        }
        result()
        await persistence.flush()
        result()
        if (prepared.count > 1) {
          if (!accepted) {
            try {
              await submitBatch(nodeId)
            } catch (error) {
              rejected = error instanceof APIError && error.status < 500
              throw error
            }
            accepted = true
          }
          return nodeId
        }
        if (!accepted) {
          const scope = await persistence.beforeOperation()
          result()
          input ??= {
            ...imageInput(editor.read(), editor.read().catalog, nodeId),
            ...scope,
            requestId: crypto.randomUUID(),
          }
          editor.images.setSubmission(nodeId, { input, pending: true })
          let task: ImageTask
          try {
            task = await generate(input)
          } catch (error) {
            rejected = error instanceof APIError && error.status < 500
            editor.images.setSubmission(nodeId, {
              input,
              pending: false,
              error: error instanceof Error ? error.message : '提交失败',
              retryable: !rejected,
            })
            throw error
          }
          accepted = true
          if (editor.read().hydration === target.hydration) editor.images.acceptTask(nodeId, task)
        }
        result()
        await persistence.flush()
        result()
        return nodeId
      } catch (error) {
        await persistence.rejectExternalWrite(error)
        throw error
      } finally {
        running = false
      }
    },
  }
}
