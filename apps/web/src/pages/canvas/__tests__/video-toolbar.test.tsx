// @vitest-environment jsdom
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { expect, it, vi } from 'vitest'
import { videoGuidanceMessages } from '@/i18n/messages/video-guidance'
import { EditorContext } from '../components/context'
import { CinemaToolbar } from '../components/cinema-kit/toolbar'
import { catalog } from '../components/cinema-kit/video/guidance'
import { PromptEditorFrame } from '../components/prompt-editor-frame'
import type { CanvasNode } from '../editor/document'
import { createCanvasEditor } from '../editor/editor'

it('keeps the video backlight and dials in sync with the toolbar and current choices', async ({
  onTestFinished,
}) => {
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
  const id = editor.commands.add('video', { x: 0, y: 0 })!
  const node = editor.read().nodes.find((n) => n.id === id)!
  const render = async (current: CanvasNode) => {
    await act(async () =>
      root.render(
        <EditorContext.Provider value={editor}>
          <PromptEditorFrame
            label="视频节点编辑器"
            video
            toolbar={<CinemaToolbar node={current} />}
          >
            {(_expanded, _window, toggle) => toggle}
          </PromptEditorFrame>
        </EditorContext.Provider>,
      ),
    )
  }
  await render(node)
  const light = host.querySelector('.video-toolbar-light')!
  const toggle = host.querySelector<HTMLButtonElement>(
    '[aria-controls][aria-label="收起导演工具箱"]',
  )!
  const row = document.getElementById(toggle.getAttribute('aria-controls')!)!
  const pocket = toggle.querySelector('svg[aria-hidden="true"]')!
  for (const part of ['swatches', 'lens', 'slate', 'arrow']) {
    expect(pocket.querySelector(`.video-pocket-${part}`)).not.toBeNull()
  }
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(row.contains(light)).toBe(true)
  expect(row.contains(host.querySelector('[data-prompt-editor-surface]'))).toBe(false)
  expect(light.getAttribute('data-open')).toBe('true')
  expect(light.getAttribute('aria-hidden')).toBe('true')
  expect(host.querySelectorAll('[data-dial]')).toHaveLength(5)
  expect(host.querySelectorAll('.video-toolbar-bezel')).toHaveLength(5)
  expect(host.querySelector('.video-toolbar-face')).toBeNull()

  await render({
    ...node,
    data: {
      ...node.data,
      cinemaLook: { video: { genre: 'Drama', lighting: 'Soft cross', lens: 'Warm Vintage' } },
    },
  })
  for (const kind of ['style', 'palette', 'camera']) {
    const dial = host.querySelector(`[data-dial="${kind}"]`)!
    expect(dial.querySelector('.video-toolbar-bezel')).toBeNull()
    expect(dial.querySelector('.video-toolbar-core')).not.toBeNull()
  }
  expect(host.querySelectorAll('.video-toolbar-bezel')).toHaveLength(2)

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
  expect(host.querySelector('.video-toolbar-bezel')).toBeNull()
  expect(host.querySelectorAll('.video-toolbar-face')).toHaveLength(5)
  expect(host.querySelector('[data-dial="style"] img')?.getAttribute('src')).toBe(style.cover)
  expect(host.querySelectorAll('[data-dial="palette"] .video-toolbar-face > span')).toHaveLength(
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
  expect(light.getAttribute('data-open')).toBe('false')
  expect(host.querySelector('[inert] [data-dial]')).not.toBeNull()
  await act(async () => toggle.click())
  expect(toggle.getAttribute('aria-label')).toBe('收起导演工具箱')
  expect(toggle.getAttribute('aria-expanded')).toBe('true')
  expect(toggle.querySelector('svg')).toBe(pocket)
  expect(document.activeElement).toBe(toggle)
  expect(light.getAttribute('data-open')).toBe('true')
  expect(host.textContent).toContain(composition.name)
  await render(node)
  expect(host.querySelectorAll('.video-toolbar-bezel')).toHaveLength(5)
  expect(host.querySelector('.video-toolbar-face, .video-toolbar-glint')).toBeNull()
})
