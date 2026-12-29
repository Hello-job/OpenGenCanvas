import { expect, it } from 'vitest'
import { stepTitle } from '../utils/presentation'
import { isCanvasEdit, isMediaCreation, timelineToolName } from '../utils/tool-names'
import type { AgentStep } from '@opengencanvas/client/types/agent'

it.each([
  ['canvas', 'get_state', 'ogc_read_canvas', '读取画布'],
  ['canvas', 'apply_ops', 'ogc_propose_edits', '修改画布'],
  ['canvas', 'arrange_nodes', 'ogc_arrange_canvas', '排列画布'],
  ['generate', 'media', 'ogc_create_media', '图片生成'],
  ['generate', 'media_batch', 'ogc_create_media_batch', '图片生成'],
])('keeps the title and action for %s / %s', (namespace, operation, current, title) => {
  const previous = [namespace, operation].join('_')
  for (const name of [previous, current]) {
    expect(timelineToolName(name)).toBe(current)
    expect(stepTitle({ name, kind: 'tool' } as AgentStep)).toBe(title)
    expect(isCanvasEdit(name)).toBe(['ogc_propose_edits', 'ogc_arrange_canvas'].includes(current))
    expect(isMediaCreation(name)).toBe(current.startsWith('ogc_create_media'))
  }
  for (const other of [`plugin_${previous}`, `${previous}_extra`, operation]) {
    expect(timelineToolName(other)).toBe(other)
  }
})

it.each([
  'example_ogc_create_media',
  'canvas_media',
  'generate_get_state',
  'generate__media',
  'canvas',
])('leaves unrelated %s unchanged', (name) => {
  expect(timelineToolName(name)).toBe(name)
})
