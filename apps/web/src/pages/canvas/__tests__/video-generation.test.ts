import { describe, expect, it } from 'vitest'
import { imageInput, isActiveTask } from '@/pages/canvas/editor/image/generation'
import { mergeTasks, reconcileResults } from '@/pages/canvas/editor/image/task-cache'
import { videoPolicy } from '@/pages/canvas/editor/nodes/video'
import {
  previewSize,
  selectModel,
  type ModelTemplate,
} from '@opengencanvas/client/lib/models/parameters'
import type { CanvasNode } from '@/pages/canvas/editor/document'
import type { ImageTask } from '@opengencanvas/client/types/image-generation'

const id = '12345678-1234-4234-8234-123456789abc'
const asset = {
  id,
  contentType: 'video/mp4' as const,
  width: 640,
  height: 360,
  byteSize: 100,
  createdAt: '2026-10-26T00:00:00Z',
  url: `/api/v1/video-assets/${id}`,
}
const model: ModelTemplate = {
  id: 'edit',
  revision: 'v1',
  name: 'Edit',
  kind: 'video',
  canGenerate: true,
  minVideos: 1,
  maxVideos: 1,
  maxImages: 0,
  fields: [],
}
const source: CanvasNode = {
  id: 'source',
  type: 'video',
  schemaVersion: 1,
  name: 'Source',
  position: { x: 0, y: 0 },
  data: { text: '', prompt: '', result: asset },
}
const target: CanvasNode = {
  id: 'target',
  type: 'video',
  schemaVersion: 1,
  name: 'Edit',
  position: { x: 600, y: 0 },
  data: { text: '', prompt: 'Edit this shot', generation: selectModel(undefined, model) },
}

describe('video generation ownership and recovery', () => {
  it('validates the duration of Seedance audio and sends the audio and effect IDs', () => {
    const seed = {
      ...model,
      minVideos: 0,
      supportsSeedanceDraft: true,
      supportsAudioReference: true,
    }
    const audio: CanvasNode = {
      ...source,
      type: 'audio',
      data: {
        text: '',
        prompt: '',
        result: { ...asset, width: 0, height: 0, contentType: 'audio/mpeg', durationMs: 4500 },
      },
    }
    const effect: CanvasNode = {
      ...source,
      id: 'style',
      type: 'text',
      data: { text: '水墨', prompt: '', authoring: { videoEffectId: 'ink' } },
    }
    const doc = {
      nodes: [audio, effect, target],
      edges: [
        { id: 'a', source: audio.id, target: target.id, order: 0 },
        { id: 'b', source: effect.id, target: target.id, order: 1 },
      ],
    }
    const input = imageInput(doc, [seed], target.id)
    expect(input.inputAudioAssetIds).toEqual([asset.id])
    expect(input.prompt).toContain('水墨')
    expect(input.videoEffectId).toBe('ink')
    if (audio.data.result?.contentType === 'audio/mpeg') audio.data.result.durationMs = 31000
    expect(() => imageInput(doc, [seed], target.id)).toThrow('2–30 秒')
    expect(() => imageInput(doc, [model], target.id)).toThrow('不支持参考音频')
  })
  it('submits ordered asset IDs and requires the model’s source video', () => {
    expect(() => imageInput({ nodes: [target], edges: [] }, [model], target.id)).toThrow('参考视频')
    const input = imageInput(
      {
        nodes: [source, target],
        edges: [{ id: 'edge', source: source.id, target: target.id, order: 0 }],
      },
      [model],
      target.id,
    )
    expect(input.inputVideoAssetIds).toEqual([asset.id])
    expect(JSON.stringify(input)).not.toContain(asset.url)
  })
  it('combines shot direction and look with video parameters and its source asset', () => {
    const edited: CanvasNode = {
      ...target,
      data: {
        ...target.data,
        prompt: '跟随 [video 1] 的主体。\n\n运镜：急速后移。镜头从近处快速后撤。',
        cinemaLook: { style: '3D动画风', palette: { name: '冷色', colors: ['#123456'] } },
      },
    }
    const input = imageInput(
      {
        nodes: [source, edited],
        edges: [{ id: 'edge', source: source.id, target: edited.id, order: 0 }],
      },
      [model],
      edited.id,
    )
    expect(input.prompt).toBe(
      edited.data.prompt +
        '\n\n配色：冷色（#123456）\n\n画面风格：3D动画风。保持清晰的主体轮廓和分明的前中后景，用柔和的面光与轮廓光塑造体积。呈现圆润的立体造型、细腻的材质高光与自然的接触阴影。',
    )
    expect(input.parameters).toEqual(target.data.generation?.parameters)
    expect(input.inputVideoAssetIds).toEqual([asset.id])
    expect(input.imageRecipe).toBeUndefined()
  })
  it('retains video assets through save and restore but cannot apply an image task to a video node', () => {
    const saved = {
      ...source,
      size: { width: 480, height: 270 },
      zIndex: 0,
      ...videoPolicy.serialize(source, id),
    }
    expect(saved.data.assetId).toBe(asset.id)
    expect(videoPolicy.restore(saved).result?.id).toBe(asset.id)
    const task = {
      id: 'image-task',
      kind: 'image',
      status: 'succeeded',
      result: { ...asset, contentType: 'image/png' },
    } as ImageTask
    const doc = { nodes: [source], edges: [] }
    expect(reconcileResults(doc, { source: task.id }, { [task.id]: task })).toBe(doc)
    expect(
      reconcileResults({ nodes: [], edges: [] }, { source: task.id }, { [task.id]: task }).nodes,
    ).toEqual([])
  })
  it('keeps an acknowledged video recovery active while a stale task response is in flight', () => {
    const failed = {
      id: 'video-task',
      kind: 'video',
      status: 'failed',
      errorCode: 'upstream_timeout',
      updatedAt: '2026-12-03T08:00:00Z',
      canRecover: true,
    } as ImageTask
    const recovering: ImageTask = {
      ...failed,
      canRecover: false,
      mediaAction: {
        id: 'action',
        taskId: failed.id,
        operation: 'recover',
        status: 'queued',
        verified: false,
        createdAt: '2026-12-03T08:01:00Z',
        updatedAt: '2026-12-03T08:01:00Z',
      },
    }
    const cached = { [recovering.id]: recovering }
    expect(isActiveTask(recovering)).toBe(true)
    expect(mergeTasks(cached, [failed])).toBe(cached)
    const complete: ImageTask = {
      ...recovering,
      status: 'succeeded',
      updatedAt: '2026-12-03T08:02:00Z',
      mediaAction: {
        ...recovering.mediaAction!,
        status: 'completed',
        verified: true,
        updatedAt: '2026-12-03T08:02:00Z',
      },
    }
    const next = mergeTasks(cached, [complete])
    expect(next[recovering.id]).toBe(complete)
    expect(isActiveTask(complete)).toBe(false)
  })
  it('uses finite canvas sizes for provider-selected aspect ratios', () => {
    const auto: ModelTemplate = {
      ...model,
      fields: [
        {
          key: 'ratio',
          label: '比例',
          kind: 'choices',
          default: 'auto',
          options: [{ value: 'auto', label: '自动' }],
        },
      ],
    }
    expect(previewSize(selectModel(undefined, auto), [auto])).toEqual({ width: 480, height: 270 })
  })
})
