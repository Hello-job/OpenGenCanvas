// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClientProvider } from '@tanstack/react-query'
import { ReactFlowProvider } from '@xyflow/react'
import { expect, it, onTestFinished, vi } from 'vitest'
import { cinemaPalettes, cinemaStyles } from '@/constants/cinema-kit'
import { videoGuidanceMessages } from '@/i18n/messages/video-guidance'
import { EditorContext } from '../components/context'
import { catalog } from '../components/cinema-kit/video/guidance'
import { ImageEditor } from '../components/nodes/image/image-editor'
import { VideoEditor } from '../components/nodes/video/video-editor'
import type { CanvasNode } from '../editor/document'
import { createCanvasEditor } from '../editor/editor'

async function mountToolbar(type: 'image' | 'video') {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
  vi.stubGlobal('matchMedia', () => ({
    matches: true,
    addListener() {},
    removeListener() {},
    addEventListener() {},
    removeEventListener() {},
  }))
  const host = document.createElement('div')
  document.body.append(host)
  const root = createRoot(host)
  onTestFinished(async () => {
    await act(async () => root.unmount())
    host.remove()
    vi.unstubAllGlobals()
  })
  const editor = createCanvasEditor()
  const Editor = type === 'video' ? VideoEditor : ImageEditor
  const id = editor.commands.add(type, { x: 0, y: 0 })!
  const current = () => editor.read().nodes.find((n) => n.id === id)!
  const node = current()
  const render = async (current: CanvasNode) => {
    await act(async () =>
      root.render(
        <EditorContext.Provider value={editor}>
          <QueryClientProvider client={editor.queryClient}>
            <ReactFlowProvider>
              <Editor node={current} />
            </ReactFlowProvider>
          </QueryClientProvider>
        </EditorContext.Provider>,
      ),
    )
  }
  await render(node)
  const toggle = host.querySelector<HTMLButtonElement>(
    '[data-prompt-editor-surface] .cinema-toolbar-toggle',
  )!
  const row = document.getElementById(toggle.getAttribute('aria-controls')!)!
  const pocket = toggle.querySelector('svg[aria-hidden="true"]')!
  for (const part of ['swatches', 'lens', 'slate', 'arrow']) {
    expect(pocket.querySelector(`.cinema-pocket-${part}`)).not.toBeNull()
  }
  return { host, node, render, toggle, row, pocket, current, editor }
}

it.each(['image', 'video'] as const)(
  'keeps the %s prompt height when the tools toggle',
  async (type) => {
    const { host, toggle } = await mountToolbar(type)
    const prompt = () => host.querySelector('.tiptap')!.parentElement!
    const input = prompt()
    expect(input.classList).toContain('h-24')
    await act(async () => toggle.click())
    expect(prompt()).toBe(input)
    expect(input.classList).toContain('h-24')
  },
)

it('keeps the image pocket toggle in the prompt when its three tools open and close', async () => {
  const { host, toggle, row, pocket } = await mountToolbar('image')
  expect(toggle.getAttribute('aria-label')).toBe('展开导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(row.hasAttribute('inert')).toBe(true)
  expect(row.querySelector('[data-floor-layer]')).toBeNull()

  await act(async () => toggle.click())
  expect(host.querySelectorAll('.cinema-toolbar-toggle')).toHaveLength(1)
  expect(host.querySelector('[data-prompt-editor-surface] .cinema-toolbar-toggle svg')).toBe(pocket)
  expect(toggle.getAttribute('aria-label')).toBe('收起导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(document.activeElement).toBe(toggle)
  expect(row.hasAttribute('inert')).toBe(false)
  expect([...row.querySelectorAll('button')].map((b) => b.getAttribute('aria-label'))).toEqual([
    '相机',
    '配色',
    '风格',
  ])

  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(row.hasAttribute('inert')).toBe(true)
  expect(toggle.querySelector('svg')).toBe(pocket)
  expect(document.activeElement).toBe(toggle)
})

it('shows and clears image previews through the three image dialogs', async () => {
  const { current, render, toggle, row } = await mountToolbar('image')
  async function openTool(kind: string) {
    const button = row.querySelector(`[data-dial="${kind}"]`)!.closest('button')!
    await act(async () => button.click())
    expect(button.getAttribute('aria-expanded')).toBe('true')
  }
  async function choose(label: string) {
    const buttons = document.querySelectorAll<HTMLButtonElement>('[role="dialog"] button')
    const button = [...buttons].find(
      (b) => (b.getAttribute('aria-label') ?? b.textContent) === label,
    )!
    await act(async () => button.click())
  }
  await act(async () => toggle.click())
  expect(
    [...row.querySelectorAll<HTMLElement>('[data-dial]')].map((dial) => dial.dataset.dial),
  ).toEqual(['camera', 'palette', 'style'])
  expect(row.querySelectorAll('.cinema-toolbar-bezel')).toHaveLength(3)

  const [style, cover] = cinemaStyles[0]
  const palette = cinemaPalettes[0]
  await openTool('camera')
  await choose('下一个焦距')
  await choose('下一个焦距')
  await choose('确认')
  await openTool('palette')
  await choose(palette.name)
  await choose('确认')
  await openTool('style')
  await choose('确认')
  expect(current().data.imageRecipe?.camera?.focal).toBe('35mm')
  expect(current().data.cinemaLook).toEqual({ style, palette })
  await render(current())
  expect(row.querySelector('.cinema-toolbar-bezel')).toBeNull()
  expect(row.querySelectorAll('.cinema-toolbar-face')).toHaveLength(3)
  expect(row.querySelector('[data-dial="camera"] .cinema-toolbar-glint')).not.toBeNull()
  expect(row.querySelector('[data-dial="style"] img')?.getAttribute('src')).toBe(
    '/skill-covers/' + cover + '.webp',
  )
  const swatches = row.querySelectorAll<HTMLElement>(
    '[data-dial="palette"] .cinema-toolbar-face > span',
  )
  expect([...swatches].map((s) => s.style.backgroundColor)).toEqual(
    palette.colors.map((color) => {
      const swatch = document.createElement('span')
      swatch.style.backgroundColor = color
      return swatch.style.backgroundColor
    }),
  )
  for (const [label, value] of [
    ['相机', '35mm'],
    ['配色', palette.name],
    ['风格', style],
  ]) {
    const button = row.querySelector<HTMLButtonElement>(`[aria-label="${label}：${value}"]`)!
    expect(button.title).toBe(value)
    expect(button.textContent).toBe(label + value)
  }

  for (const kind of ['camera', 'palette', 'style']) {
    await openTool(kind)
    await choose('清除')
    await render(current())
    expect(row.querySelector(`[data-dial="${kind}"] .cinema-toolbar-bezel`)).not.toBeNull()
  }
  expect(current().data.imageRecipe).toBeUndefined()
  expect(current().data.cinemaLook).toBeUndefined()
  expect(row.querySelectorAll('.cinema-toolbar-bezel')).toHaveLength(3)
  expect(row.querySelector('.cinema-toolbar-face, .cinema-toolbar-glint')).toBeNull()
})

it('keeps saved image choices visible but inactive in read-only mode', async () => {
  const { editor, node, render, toggle, row } = await mountToolbar('image')
  await act(async () => toggle.click())
  const camera = { body: 'auto', lens: 'auto', focal: '35mm', aperture: 'f/4' }
  await render({
    ...node,
    data: { ...node.data, imageRecipe: { id: 'custom', camera } },
  })
  await act(async () => editor.commands.setWritable(false))
  expect(row.querySelectorAll('button:disabled')).toHaveLength(3)
  expect(row.querySelector('[aria-label="相机：35mm · f/4"] .cinema-toolbar-glint')).not.toBeNull()
  await render({
    ...node,
    data: { ...node.data, imageRecipe: { id: 'custom', camera: { ...camera, enabled: false } } },
  })
  expect(row.querySelector('[aria-label="相机"] .cinema-toolbar-bezel')).not.toBeNull()
})

it('shows the video dials and current choices without a colored backdrop', async () => {
  const { host, node, render, toggle, row, pocket } = await mountToolbar('video')
  expect(toggle.getAttribute('aria-label')).toBe('收起导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(row.querySelector('[data-floor-layer]')).toBeNull()
  expect(row.contains(host.querySelector('[data-prompt-editor-surface]'))).toBe(false)
  expect(row.querySelectorAll('[data-dial]')).toHaveLength(5)
  expect(host.querySelectorAll('.cinema-toolbar-bezel')).toHaveLength(5)
  expect(host.querySelector('.cinema-toolbar-face')).toBeNull()

  await render({
    ...node,
    data: {
      ...node.data,
      cinemaLook: { video: { genre: 'Drama', lighting: 'Soft cross', lens: 'Warm Vintage' } },
    },
  })
  for (const kind of ['style', 'palette', 'camera']) {
    const dial = host.querySelector(`[data-dial="${kind}"]`)!
    expect(dial.querySelector('.cinema-toolbar-bezel')).toBeNull()
    expect(dial.querySelector('.cinema-toolbar-core')).not.toBeNull()
  }
  expect(host.querySelectorAll('.cinema-toolbar-bezel')).toHaveLength(2)

  const style = catalog.style[0]
  const palette = catalog.palette[0]
  const composition = catalog.composition[1]
  await render({
    ...node,
    data: {
      ...node.data,
      prompt: videoGuidanceMessages.line(composition.text),
      cinemaLook: {
        style: style.id,
        palette: { name: palette.id, colors: palette.colors },
        video: { pace: 'Single shot', camera: '35mm Film' },
      },
    },
  })
  expect(host.querySelector('.cinema-toolbar-bezel')).toBeNull()
  expect(host.querySelectorAll('.cinema-toolbar-face')).toHaveLength(5)
  expect(host.querySelector('[data-dial="style"] img')?.getAttribute('src')).toBe(style.cover)
  expect(host.querySelectorAll('[data-dial="palette"] .cinema-toolbar-face > span')).toHaveLength(
    palette.colors.length,
  )
  expect(host.querySelector('[data-dial="composition"] svg')).not.toBeNull()
  expect(host.querySelector('[data-dial="pace"] svg')).not.toBeNull()
  expect(host.querySelector('[aria-label="相机：35mm Film"]')?.textContent).toContain('35mm')
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-label')).toBe('展开导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('false')
  expect(toggle.querySelector('svg')).toBe(pocket)
  expect(document.activeElement).toBe(toggle)
  expect(row.hasAttribute('inert')).toBe(true)
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-label')).toBe('收起导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(toggle.querySelector('svg')).toBe(pocket)
  expect(document.activeElement).toBe(toggle)
  expect(row.hasAttribute('inert')).toBe(false)
  expect(row.querySelector('[data-floor-layer]')).toBeNull()
  expect(host.textContent).toContain(composition.name)
  await render(node)
  expect(host.querySelectorAll('.cinema-toolbar-bezel')).toHaveLength(5)
  expect(host.querySelector('.cinema-toolbar-face, .cinema-toolbar-glint')).toBeNull()
})
