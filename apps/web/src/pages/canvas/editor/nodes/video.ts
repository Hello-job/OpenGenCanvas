import { isTimelineNode, timelineNodeSize } from '../video/timeline-node'
import { previewSize } from '@opengencanvas/client/lib/models/parameters'
import type { NodePolicy } from './policy'
import { readDraft, restoreDraft, serializeDraft, isRecord } from './draft-data'

export const videoPolicy: NodePolicy = {
  type: 'video',
  createData: () => ({ text: '', prompt: '' }),
  outputPort: 'video',
  referencePort: 'reference-video',
  defaultName: '视频节点',
  inputField: 'prompt',
  modelKind: 'video',
  acceptsInput: true,
  size: (node, catalog) =>
    isTimelineNode(node)
      ? timelineNodeSize
      : previewSize(
          node.data.generation,
          catalog,
          node.data.result?.contentType === 'video/mp4' ? node.data.result : undefined,
          node.size,
        ),
  serialize: (node, taskId) => ({
    data: {
      ...serializeDraft(node).data,
      ...(node.data.outputSelection ? { outputSelection: node.data.outputSelection } : {}),
      ...(node.data.result?.contentType === 'video/mp4' ? { assetId: node.data.result.id } : {}),
    },
    ...(node.data.result?.contentType === 'video/mp4' ? { result: { ...node.data.result } } : {}),
    ...(taskId && /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(taskId) ? { taskId } : {}),
  }),
  restore: (node) => ({
    ...restoreDraft(node),
    outputSelection: node.data.outputSelection,
    result: node.result?.contentType === 'video/mp4' ? node.result : undefined,
  }),
  clipboard: (data, catalog) => {
    const draft = readDraft(data, 'video', catalog)
    if (!draft || !isRecord(data) || !isRecord(data.result)) return draft
    const r = data.result
    if (
      typeof r.id === 'string' &&
      /^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(r.id) &&
      r.contentType === 'video/mp4' &&
      typeof r.width === 'number' &&
      Number.isInteger(r.width) &&
      r.width > 0 &&
      r.width <= 16384 &&
      typeof r.height === 'number' &&
      Number.isInteger(r.height) &&
      r.height > 0 &&
      r.height <= 16384 &&
      typeof r.byteSize === 'number' &&
      Number.isInteger(r.byteSize) &&
      r.byteSize > 0 &&
      typeof r.createdAt === 'string'
    ) {
      draft.result = {
        id: r.id,
        contentType: 'video/mp4',
        width: r.width,
        height: r.height,
        byteSize: r.byteSize,
        createdAt: r.createdAt,
        url: `/api/v1/video-assets/${r.id}`,
      }
    }
    return draft
  },
}
