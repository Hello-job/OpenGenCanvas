// @vitest-environment jsdom
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { AddNode } from '../components/add-node-menu'
import { CanvasMenus } from '../components/canvas-menus'
import { EditorContext } from '../components/context'
import { createCanvasEditor } from '../editor/editor'

let root: Root
let host: HTMLDivElement
const add = vi.fn<AddNode>()
const upload = vi.fn<() => void>()
const close = vi.fn<() => void>()

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addEventListener() {},
    removeEventListener() {},
    addListener() {},
    removeListener() {},
  }))
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})

afterEach(async () => {
  await act(async () => root.unmount())
  host.remove()
  vi.unstubAllGlobals()
})

const entries = () => [
  ...document.querySelectorAll<HTMLButtonElement>('[role="menuitem"][data-label]'),
]
const names = () => entries().map((button) => button.dataset.label)
const item = (name: string) =>
  document.querySelector<HTMLButtonElement>(`button[data-label="${name}"]`)!
const click = async (name: string) => act(async () => item(name).click())

async function mount(
  kind: 'canvas' | 'add',
  { team = false, writable = true, connected = false, fromDirector = false, toolbar = false } = {},
) {
  const editor = createCanvasEditor()
  editor.session.setState({ writable, scopeId: team ? 'team:test' : 'personal:test' })
  const source =
    connected || fromDirector
      ? editor.commands.add(fromDirector ? 'director' : 'audio', { x: 0, y: 0 })
      : undefined
  const point = { x: 175, y: 409 }
  const execute = vi.fn<(id: string) => void>()
  const showAddMenu = vi.fn<() => void>()
  await act(async () =>
    root.render(
      <EditorContext.Provider value={editor}>
        <CanvasMenus
          menu={{ ...point, kind, source, toolbar, focusOnOpen: false }}
          team={team}
          writable={writable}
          mod="⌘"
          close={close}
          addTrigger={{ current: null }}
          showAddMenu={showAddMenu}
          keepAddMenu={() => {}}
          leaveAddMenu={() => {}}
          toolContext={() => ({
            editor,
            point,
            copy: async () => {},
            paste: async () => {},
            download: () => {},
          })}
          executeTool={execute}
          add={add}
          upload={upload}
        />
      </EditorContext.Provider>,
    ),
  )
  return { editor, execute, showAddMenu }
}

it('shows the compact six-action canvas menu before the node picker', async () => {
  const { showAddMenu, execute } = await mount('canvas')
  const panel = document.querySelector('[role="menu"][aria-label="画布菜单"]')!
  expect(panel.classList.contains('rounded-[var(--radius-navigation)]')).toBe(true)
  expect(panel.classList.contains('w-[200px]')).toBe(true)
  expect(panel.querySelectorAll('hr')).toHaveLength(2)
  expect(names()).toEqual(['上传', '添加节点', '添加图片编辑器', '撤销', '重做', '粘贴'])
  expect(
    entries()
      .filter((button) => button.disabled)
      .map((button) => button.dataset.label),
  ).toEqual(['撤销', '重做'])
  expect(item('粘贴').textContent).toBe('粘贴⌘V')
  await click('上传')
  await click('添加节点')
  await click('添加图片编辑器')
  await click('粘贴')
  expect(upload).toHaveBeenCalledOnce()
  expect(showAddMenu).toHaveBeenCalledOnce()
  expect(add).not.toHaveBeenCalled()
  expect(execute).toHaveBeenCalledWith('canvas.add-image-editor')
  expect(execute).toHaveBeenCalledWith('paste')
})

it('updates undo and redo availability in the canvas menu', async () => {
  const { editor } = await mount('canvas')
  await act(async () => {
    editor.commands.add('text', { x: 0, y: 0 })
  })
  expect(item('撤销').disabled).toBe(false)
  await act(async () => editor.commands.undo())
  expect(item('撤销').disabled).toBe(true)
  expect(item('重做').disabled).toBe(false)
})

it('keeps all canvas context actions disabled in read-only mode', async () => {
  const { showAddMenu, execute } = await mount('canvas', { writable: false })
  expect(entries()).toHaveLength(6)
  expect(entries().every((button) => button.disabled)).toBe(true)
  await click('添加节点')
  await click('粘贴')
  expect(showAddMenu).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
})

it('applies the dock corners only to the toolbar entry of the shared node picker', async () => {
  await mount('add', { toolbar: true })
  const portal = document.querySelector('[data-context-menu-portal]')!
  expect(portal.classList.contains('canvas-dock-menu')).toBe(true)
  expect(item('图片').classList.contains('rounded-[var(--radius-control)]')).toBe(true)

  await mount('add')
  expect(document.querySelector('.canvas-dock-menu')).toBeNull()
  expect(item('图片')).toBeTruthy()
})

it('keeps a distinct decorative icon for every action and moves one highlight with focus', async () => {
  await mount('add')
  const masks = entries().map((button) => {
    const tile = button.querySelector('.add-node-icon')
    expect(tile?.getAttribute('aria-hidden')).toBe('true')
    return tile?.querySelector('span')?.style.maskImage
  })
  expect(masks.every(Boolean)).toBe(true)
  expect(new Set(masks).size).toBe(entries().length)

  const menu = item('图片').closest('[role="menu"]')!
  const highlighted = () =>
    entries().filter((row) => row.querySelector('[data-context-menu-highlight]'))
  const point = async (name: string) =>
    act(async () => {
      item(name).dispatchEvent(new MouseEvent('pointermove', { bubbles: true }))
    })
  expect(highlighted()).toEqual([])
  await point('图片')
  expect(highlighted()).toEqual([item('图片')])
  await act(async () => {
    item('图片').dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true }))
  })
  expect(document.activeElement).toBe(item('视频'))
  expect(highlighted()).toEqual([item('视频')])
  expect(menu.getAttribute('data-pointing')).toBe('false')
  await point('音频')
  expect(highlighted()).toEqual([item('音频')])
  expect(menu.getAttribute('data-pointing')).toBe('true')
  expect(add).not.toHaveBeenCalled()
})

it('shows only the original creation actions and upload, with one direct script action', async () => {
  const { execute } = await mount('add')
  const panel = document.querySelector('[role="menu"][aria-label="添加节点"]')!
  expect(panel.classList.contains('w-[220px]')).toBe(true)
  expect(panel.classList.contains('rounded-[var(--radius-navigation)]')).toBe(true)
  expect(names()).toEqual([
    '文本',
    'AI 文本',
    '脚本',
    '图片',
    '视频',
    '3D 导演台',
    '音频',
    '视频剪辑器',
    '图片编辑器',
    'SVG 矢量编辑器',
    '上传',
  ])
  expect(panel.querySelectorAll('button')).toHaveLength(11)
  expect(item('脚本').hasAttribute('aria-haspopup')).toBe(false)
  await click('脚本')
  expect(add).toHaveBeenCalledWith('script')
  await click('3D 导演台')
  expect(add).toHaveBeenCalledWith('director')
  await click('视频剪辑器')
  expect(add).toHaveBeenCalledWith('video', false, 'timeline')
  await click('AI 文本')
  expect(add).toHaveBeenCalledWith('text', true)
  await click('SVG 矢量编辑器')
  expect(add).toHaveBeenCalledWith('image', false, 'vector')
  await click('图片编辑器')
  expect(execute).toHaveBeenCalledWith('canvas.add-image-editor')
  await click('上传')
  expect(upload).toHaveBeenCalledOnce()
})

it('offers image and video nodes from a director output', async () => {
  await mount('add', { fromDirector: true })
  expect(names()).toEqual(['图片', '视频'])
  await click('视频')
  expect(add).toHaveBeenCalledWith('video')
})
it('limits a connection from audio to compatible nodes', async () => {
  await mount('add', { connected: true })
  expect(names()).toEqual(['脚本', '视频', '视频剪辑器'])
  await click('视频剪辑器')
  expect(add).toHaveBeenCalledWith('video', false, 'timeline')
  await click('脚本')
  expect(add).toHaveBeenCalledWith('script')
})

it('keeps the existing team restrictions and disables creation in read-only mode', async () => {
  const { execute } = await mount('add', { team: true, writable: false })
  expect(names()).toEqual([
    '文本',
    '图片',
    '视频',
    '音频',
    '视频剪辑器',
    '图片编辑器',
    'SVG 矢量编辑器',
    '上传',
  ])
  expect(entries().every((button) => button.disabled)).toBe(true)
  await click('文本')
  await click('图片编辑器')
  await click('上传')
  expect(add).not.toHaveBeenCalled()
  expect(execute).not.toHaveBeenCalled()
  expect(upload).not.toHaveBeenCalled()
})
