// @vitest-environment jsdom
import { act, useState, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'
import { scriptDefinition } from '@/pages/canvas/components/nodes/script/script-node'
import { useScriptNode, type ScriptPanel } from '@/pages/canvas/hooks/use-script-node'
import { createCanvasEditor } from '@/pages/canvas/editor/editor'
import type { NodeViewProps } from '@/pages/canvas/components/nodes/registry'

vi.mock('@/pages/canvas/hooks/use-script-node', () => ({
  useScriptNode: vi.fn<typeof useScriptNode>(),
}))
vi.mock('@/pages/canvas/components/canvas-node-shell', () => ({
  CanvasNodeShell: ({ children }: { children: ReactNode }) => children,
}))
vi.mock('@/pages/canvas/components/nodes/script/generation-panel', () => ({
  ScriptGenerationPanel: () => <section aria-label="脚本生成器" />,
  ScriptTaskStatus: () => null,
}))
vi.mock('@xyflow/react', () => {
  const flow = {
    getViewport: () => ({ x: 0, y: 0, zoom: 1 }),
    getZoom: () => 1,
    fitBounds: vi.fn<() => void>(),
    setViewport: vi.fn<() => void>(),
  }
  return {
    Position: { Top: 'top', Bottom: 'bottom' },
    useReactFlow: () => flow,
    NodeToolbar: ({ isVisible, children }: { isVisible: boolean; children: ReactNode }) =>
      isVisible ? children : null,
  }
})
afterEach(() => vi.resetAllMocks())

it('opens the generator on selecting an empty node, closes on deselection, and respects read-only', async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  vi.stubGlobal('matchMedia', () => ({
    matches: false,
    addEventListener() {},
    removeEventListener() {},
  }))
  const editor = createCanvasEditor()
  editor.commands.add('script', { x: 0, y: 0 })
  const node = editor.read().nodes[0]
  let writable = true
  let close!: () => void
  vi.mocked(useScriptNode).mockImplementation(function useController() {
    const [panel, setPanel] = useState<ScriptPanel>(null)
    close = () => setPanel(null)
    return {
      editor,
      node,
      doc: node.data.script!,
      catalog: [],
      panel,
      setPanel,
      writable,
      locked: !writable,
    } as unknown as ReturnType<typeof useScriptNode>
  })
  const host = document.createElement('div')
  const root = createRoot(host)
  const Component = scriptDefinition.Component
  const render = async (selected: boolean) => {
    await act(async () => {
      editor.commands.select(selected ? node.id : null)
      root.render(
        <Component {...({ node, selected, definition: scriptDefinition } as NodeViewProps)} />,
      )
    })
  }
  const panel = () => host.querySelector('[aria-label="脚本生成器"]')
  try {
    await render(false)
    expect(panel()).toBeNull()
    await render(true)
    expect(panel()).not.toBeNull()
    await act(async () => close())
    expect(panel()).toBeNull()
    await render(false)
    await render(true)
    expect(panel()).not.toBeNull()
    writable = false
    await render(false)
    await render(true)
    expect(panel()).toBeNull()
  } finally {
    await act(async () => root.unmount())
    editor.queryClient.clear()
    vi.unstubAllGlobals()
  }
})
