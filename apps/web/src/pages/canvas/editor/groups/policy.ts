import type { NodePolicy } from '../nodes/policy'
import { isRecord } from '../nodes/draft-data'
export const defaultGroupColor = '#9ca3af' as const
export const groupColors = [
  'transparent',
  defaultGroupColor,
  '#ef4444',
  '#f97316',
  '#f59e0b',
  '#22c55e',
  '#06b6d4',
  '#3b82f6',
  '#a855f7',
  '#ec4899',
  '#a3e635',
  '#2dd4bf',
  '#6366f1',
  '#783f31',
  '#fecaca',
  '#fef3c7',
  '#bbf7d0',
  '#a5f3fc',
  '#c7d2fe',
  '#fbcfe8',
  '#ffffff',
  '#5f2d24',
  '#ff7850',
  '#febb34',
  '#b6e833',
  '#31ef54',
  '#0df1b7',
  '#20c6eb',
  '#4685fe',
  '#8351fc',
  '#e043e3',
  '#ff44a1',
  '#ff4d63',
  '#d6d7d9',
  '#faf6d2',
  '#d1f7d6',
  '#ccebf7',
  '#d6cdf7',
  '#fad2e7',
] as const
export const groupPolicy: NodePolicy = {
  type: 'group',
  defaultName: '分组',
  createData: () => ({ text: '', prompt: '', group: { members: [], color: defaultGroupColor } }),
  outputPort: 'image',
  referencePort: 'reference-image',
  acceptsInput: false,
  inputField: 'prompt',
  size: (node) => node.size ?? { width: 600, height: 400 },
  serialize: (node) => ({
    data: { text: '', prompt: '', group: structuredClone(node.data.group!) },
  }),
  restore: (node) => ({ text: '', prompt: '', group: node.data.group }),
  clipboard: (data) => {
    if (!isRecord(data) || !isRecord(data.group)) return null
    const { members, color, scriptSource } = data.group
    if (
      !Array.isArray(members) ||
      members.length > 999 ||
      !members.every((id) => typeof id === 'string') ||
      !groupColors.some((value) => value === color)
    )
      return null
    if (
      scriptSource !== undefined &&
      (!isRecord(scriptSource) ||
        typeof scriptSource.nodeId !== 'string' ||
        !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(scriptSource.nodeId) ||
        (scriptSource.sequence !== undefined &&
          (!Number.isSafeInteger(scriptSource.sequence) || Number(scriptSource.sequence) < 1)) ||
        !Number.isSafeInteger(scriptSource.revision) ||
        Number(scriptSource.revision) < 1 ||
        !['assets', 'image', 'video'].includes(String(scriptSource.kind)) ||
        !Array.isArray(scriptSource.itemIds) ||
        scriptSource.itemIds.length !== members.length ||
        scriptSource.itemIds.length > 100 ||
        new Set(scriptSource.itemIds).size !== scriptSource.itemIds.length ||
        scriptSource.itemIds.some(
          (id) => typeof id !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id),
        ) ||
        (scriptSource.sourceImageVersionIds !== undefined &&
          (scriptSource.kind !== 'video' ||
            !Array.isArray(scriptSource.sourceImageVersionIds) ||
            scriptSource.sourceImageVersionIds.length !== members.length ||
            scriptSource.sourceImageVersionIds.some(
              (id) =>
                id !== null &&
                (typeof id !== 'string' || !/^[a-f\d]{8}(-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(id)),
            ))))
    )
      return null
    return {
      text: '',
      prompt: '',
      group: {
        members: [...members],
        color: color as (typeof groupColors)[number],
        ...(scriptSource
          ? {
              scriptSource: {
                ...(scriptSource.sequence !== undefined
                  ? { sequence: Number(scriptSource.sequence) }
                  : {}),
                nodeId: String(scriptSource.nodeId),
                revision: Number(scriptSource.revision),
                kind: scriptSource.kind as 'assets' | 'image' | 'video',
                itemIds: [...(scriptSource.itemIds as string[])],
                ...(scriptSource.sourceImageVersionIds
                  ? {
                      sourceImageVersionIds: [
                        ...(scriptSource.sourceImageVersionIds as (string | null)[]),
                      ],
                    }
                  : {}),
              },
            }
          : {}),
      },
    }
  },
}
