// @vitest-environment jsdom
import { act, createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it, vi } from 'vitest'
import {
  filterScriptShots,
  scriptTableFields,
  type ScriptTableFilter,
  type ScriptTableView,
} from '@/pages/canvas/editor/script/table-view'
import { createScriptDocument, createScriptShot } from '@/pages/canvas/editor/script/document'
import { ScriptTextCell } from '@/pages/canvas/components/nodes/script/text-cell'

function fixture() {
  const doc = createScriptDocument()
  doc.assets = [
    { id: 'cat', kind: 'character', name: '小猫', description: '角色设定不参与筛选' },
    { id: 'dog', kind: 'character', name: 'Dog', description: '' },
    { id: 'scene', kind: 'scene', name: '篮球场', description: '' },
    { id: 'prop', kind: 'prop', name: '篮球', description: '' },
    { id: 'unused', kind: 'character', name: '未出镜角色', description: '' },
  ]
  doc.shots = [
    {
      ...createScriptShot(),
      id: 'first',
      duration: 4,
      description: '小猫等待开场',
      dialogue: 'Hello',
      assetIds: ['cat', 'scene', 'prop'],
    },
    {
      ...createScriptShot(),
      id: 'second',
      duration: 6.5,
      description: '小狗投篮',
      dialogue: 'HELLO',
      imagePrompt: '暖色灯光',
      assetIds: ['dog', 'scene'],
    },
    { ...createScriptShot(), id: 'third', duration: 3, description: '空镜头' },
  ]
  return doc
}

const view = (...filters: ScriptTableFilter[]): ScriptTableView => ({
  hiddenColumns: [],
  filters,
})

describe('script table view', () => {
  it('keeps shot order and objects without mutating the document or view', () => {
    const doc = fixture()
    const options: ScriptTableView = { ...view(), hiddenColumns: ['dialogue'] }
    const before = structuredClone({ doc, options })
    const result = filterScriptShots(doc, options)
    expect(result.map((shot) => shot.id)).toEqual(['first', 'second', 'third'])
    expect(result[0]).toBe(doc.shots[0])
    expect({ doc, options }).toEqual(before)
    expect(scriptTableFields.some(({ key }) => (key as string) === 'shotNumber')).toBe(false)
  })

  it('combines case-insensitive text and numeric conditions with AND', () => {
    expect(
      filterScriptShots(
        fixture(),
        view(
          { field: 'dialogue', operator: 'equals', value: ' hello ' },
          { field: 'duration', operator: 'gt', value: '4' },
          { field: 'duration', operator: 'lt', value: '7' },
        ),
      ).map((shot) => shot.id),
    ).toEqual(['second'])
    expect(
      filterScriptShots(
        fixture(),
        view({ field: 'imagePrompt', operator: 'contains', value: '暖色' }),
      ).map((shot) => shot.id),
    ).toEqual(['second'])
  })

  it('projects only associated asset names for roles, scenes and props', () => {
    const doc = fixture()
    for (const [field, value, ids] of [
      ['characters', 'DOG', ['second']],
      ['scene', '篮球场', ['first', 'second']],
      ['prop', '篮球', ['first']],
      ['characters', '未出镜角色', []],
      ['characters', '角色设定', []],
    ] as const)
      expect(
        filterScriptShots(doc, view({ field, operator: 'contains', value })).map((shot) => shot.id),
      ).toEqual(ids)
    doc.shots[0].assetIds.push('deleted-asset')
    expect(
      filterScriptShots(doc, view({ field: 'characters', operator: 'equals', value: '小猫' }))[0],
    ).toBe(doc.shots[0])
  })

  it('ignores blank conditions and rejects unknown fields and invalid numeric comparisons', () => {
    const doc = fixture()
    expect(
      filterScriptShots(doc, view({ field: 'description', operator: 'contains', value: '  ' })),
    ).toHaveLength(3)
    for (const filter of [
      { field: 'unknown' as ScriptTableFilter['field'], operator: 'contains', value: 'x' },
      { field: 'duration', operator: 'gt', value: 'Infinity' },
      { field: 'duration', operator: 'lt', value: '4秒' },
      { field: 'camera', operator: 'lt', value: '4' },
      { field: 'description', operator: 'gt', value: '1' },
    ] satisfies ScriptTableFilter[])
      expect(filterScriptShots(doc, view(filter))).toEqual([])
  })
})

async function mountCell(props: Parameters<typeof ScriptTextCell>[0]) {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  const container = document.createElement('div')
  document.body.append(container)
  const root = createRoot(container)
  await act(async () => root.render(createElement(ScriptTextCell, props)))
  return {
    container,
    close: async () => {
      await act(async () => root.unmount())
      container.remove()
    },
  }
}

describe('script text cell', () => {
  it('selects the full value and protects composition and multiline input before committing once', async () => {
    const onCommit = vi.fn<(value: string) => void>()
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    const cell = await mountCell({ value: '完整的原始文本', label: '画面描述', onCommit })
    try {
      await act(async () => {
        cell.container
          .querySelector('[role="textbox"]')!
          .dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      })
      const input = cell.container.querySelector('textarea')!
      expect(document.activeElement).toBe(input)
      expect([input.selectionStart, input.selectionEnd]).toEqual([0, '完整的原始文本'.length])
      input.value = '修改后的全文\n第二行'
      await act(async () => {
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, isComposing: true }),
        )
        input.dispatchEvent(
          new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, shiftKey: true }),
        )
      })
      expect(onCommit).not.toHaveBeenCalled()
      expect(cell.container.querySelector('textarea')).toBe(input)
      await act(async () => {
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
        input.blur()
      })
      expect(onCommit).toHaveBeenCalledExactlyOnceWith('修改后的全文\n第二行')
      expect(cell.container.querySelector('textarea')).toBeNull()
    } finally {
      await cell.close()
      frame.mockRestore()
    }
  })

  it('discards Escape edits and commits changed content on blur', async () => {
    const onCommit = vi.fn<(value: string) => void>()
    const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 0)
    const cell = await mountCell({ value: '原文', label: '对白', onCommit })
    try {
      await act(async () => {
        cell.container
          .querySelector('[role="textbox"]')!
          .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      const input = cell.container.querySelector('textarea')!
      input.value = '放弃修改'
      await act(async () =>
        input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })),
      )
      expect(onCommit).not.toHaveBeenCalled()
      expect(cell.container.textContent).toBe('原文')
      await act(async () => {
        cell.container
          .querySelector('[role="textbox"]')!
          .dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))
      })
      const next = cell.container.querySelector('textarea')!
      next.value = '保留修改'
      await act(async () => next.blur())
      expect(onCommit).toHaveBeenCalledExactlyOnceWith('保留修改')
    } finally {
      await cell.close()
      frame.mockRestore()
    }
  })

  it('opens on a touch tap, ignores scrolling, and keeps read-only content selectable', async () => {
    const cell = await mountCell({
      value: '触屏内容',
      label: '音效',
      onCommit: vi.fn<(value: string) => void>(),
    })
    const pointer = (type: string, x: number) => {
      const event = new Event(type, { bubbles: true })
      Object.assign(event, { pointerType: 'touch', pointerId: 1, clientX: x, clientY: 0 })
      return event
    }
    try {
      const display = cell.container.querySelector('[role="textbox"]')!
      await act(async () => {
        display.dispatchEvent(pointer('pointerdown', 0))
        display.dispatchEvent(pointer('pointerup', 20))
      })
      expect(cell.container.querySelector('textarea')).toBeNull()
      await act(async () => {
        display.dispatchEvent(pointer('pointerdown', 0))
        display.dispatchEvent(pointer('pointerup', 0))
      })
      expect(cell.container.querySelector('textarea')).not.toBeNull()
    } finally {
      await cell.close()
    }
    const readonly = await mountCell({ value: '可复制原文', label: '画面描述', disabled: true })
    try {
      const display = readonly.container.querySelector('[role="textbox"]')!
      await act(async () => display.dispatchEvent(new MouseEvent('dblclick', { bubbles: true })))
      expect(display.getAttribute('aria-readonly')).toBe('true')
      expect(display.className).toContain('select-text')
      expect(readonly.container.querySelector('textarea')).toBeNull()
    } finally {
      await readonly.close()
    }
  })
})
