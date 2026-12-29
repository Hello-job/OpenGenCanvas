// @vitest-environment jsdom
import { act, createRef, useImperativeHandle } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { APIError } from '@opengencanvas/client/services/api/auth'
import { getCredits } from '@opengencanvas/client/services/api/credits'
import { builtinModels } from '@tests/fixtures/models'
import { createImageTask } from '@/services/api/image-generation'
import { EditorContext, PersistenceContext } from '../components/context'
import { ImageTaskStatus } from '../components/nodes/image/task-status'
import { createCanvasEditor } from '../editor/editor'
import { imageInput } from '../editor/image/generation'
import type { CanvasSaveController } from '../editor/save-controller'
import { useImageGeneration } from '../hooks/use-image-generation'

vi.mock('../components/blue-flow', () => ({ BlueFlow: () => null }))
vi.mock('@opengencanvas/client/services/api/credits', () => ({
  getCredits: vi.fn<typeof getCredits>(),
}))
vi.mock('@/services/api/image-generation', () => ({
  createImageTask: vi.fn<typeof createImageTask>(),
  listVideoTasks: async () => ({ tasks: [] }),
  listAudioTasks: async () => ({ tasks: [] }),
  listImageTasks: async () => ({ tasks: [] }),
}))

let host: HTMLDivElement
let root: Root
const scopeId = 'team:workspace'
let editor: ReturnType<typeof createCanvasEditor>
let id: string
const generate = createRef<ReturnType<typeof useImageGeneration>['submit']>()

function TestNode({ empty }: { empty: boolean }) {
  const generation = useImageGeneration(editor, async () => ({ scopeId }))
  useImperativeHandle(generate, () => generation.submit, [generation.submit])
  return <ImageTaskStatus nodeId={id} emptyMedia={empty} />
}

async function render(empty = true) {
  await act(async () =>
    root.render(
      <EditorContext.Provider value={editor}>
        <PersistenceContext.Provider
          value={{
            userId: 'me',
            controller: {} as CanvasSaveController,
            status: { mode: 'saved', message: '', localSaved: false, hasRecovery: false },
          }}
        >
          <TestNode empty={empty} />
        </PersistenceContext.Provider>
      </EditorContext.Provider>,
    ),
  )
}

async function reject(code = 'credit_insufficient') {
  vi.mocked(createImageTask).mockRejectedValueOnce(new APIError(422, code))
  const input = imageInput(editor.read(), builtinModels, id)
  await act(async () => generate.current!(id, { id: 'quote', amount: '20000000', scopeId, input }))
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
}

beforeEach(async () => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
  editor = createCanvasEditor(builtinModels)
  editor.session.setState({ scopeId })
  editor.commands.add('image', { x: 0, y: 0 })
  id = editor.read().nodes[0].id
  editor.commands.setModel(id, builtinModels[0].id)
  editor.commands.edit(id, 'keep this prompt')
  vi.mocked(getCredits).mockResolvedValue({
    scopeId,
    billingMode: 'enforced',
    version: 1,
    canManage: false,
    accounts: ['', 'someone', 'me'].map((memberId, index) => ({
      id: String(index),
      memberId,
      scopeId,
      email: '',
      reserved: '0',
      available: memberId === 'me' ? '8000000' : '1000000000',
    })),
  })
})
afterEach(async () => {
  await act(async () => root.unmount())
  editor.queryClient.clear()
  host.remove()
  vi.clearAllMocks()
})

it('uses the rejected quote and the current member balance, dismisses and allows another attempt', async () => {
  await render()
  expect(getCredits).not.toHaveBeenCalled()
  await reject()
  expect(host.textContent).toContain('还差 12 积分')
  expect(host.textContent).toContain('本次生成需要 20 积分')
  expect(host.querySelectorAll('path[stroke^="color-mix"]')).toHaveLength(24)
  expect(host.querySelector('a')?.getAttribute('href')).toBe('/credits')
  expect(host.querySelector('[role=alert]')).toBeNull()
  await act(async () => host.querySelector('button')!.click())
  expect(host.textContent).toBe('')
  expect(editor.read().nodes[0].data.prompt).toBe('keep this prompt')
  await reject()
  expect(host.textContent).toContain('还差 12 积分')
  expect(createImageTask).toHaveBeenCalledTimes(2)
})

it('keeps existing results and provider errors on the ordinary error path', async () => {
  await render(false)
  await reject()
  expect(host.querySelector('[role=alert]')).not.toBeNull()
  await reject('upstream_insufficient_balance')
  await render()
  expect(host.querySelector('[role=alert]')?.textContent).toContain('上游余额不足')
  expect(getCredits).not.toHaveBeenCalled()
})

it('does not claim zero balance or invent a deficit when the balance request fails', async () => {
  vi.mocked(getCredits).mockRejectedValueOnce(new Error('offline'))
  await render()
  await reject()
  expect(host.textContent).toContain('—')
  expect(host.textContent).not.toContain('还差')
  expect(host.textContent).toContain('查看钱包')
})

it('clears a resolved shortfall without resubmitting after a wallet update', async () => {
  await render()
  await reject()
  expect(host.textContent).toContain('还差 12 积分')
  await act(async () => {
    editor.queryClient.setQueryData(['credits', 'me', scopeId, false], {
      accounts: [{ scopeId, memberId: 'me', available: '20000000' }],
    })
    await new Promise((resolve) => setTimeout(resolve, 20))
  })
  expect(host.textContent).toBe('')
  expect(createImageTask).toHaveBeenCalledTimes(1)
})
