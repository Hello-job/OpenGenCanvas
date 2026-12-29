// @vitest-environment jsdom
import { act, createRef, type ContextType } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AgentMediaRequest, AgentRun } from '@opengencanvas/client/types/agent'
import { CanvasAgentBridgeContext } from '@/pages/agent/components/canvas/canvas-agent-bridge-context'
import { CanvasAgentLauncher } from '@/pages/agent/components/canvas/canvas-agent-launcher'
import {
  CanvasMeetingContext,
  useCanvasMeeting,
} from '@/pages/agent/components/canvas/canvas-meeting'
import { EditorContext, PersistenceContext } from '../components/context'
import { createCanvasEditor } from '../editor/editor'
import { useCanvasCrew } from '../components/crew/canvas-crew'
import { AgentPaintProvider, PaintTarget, agentPaintJobs } from '../components/crew/targets'

vi.mock('@/components/agent/floating-agent-panel', () => ({ FloatingAgentPanel: () => null }))

const persistence = { controller: { canvasId: 'canvas' } } as ContextType<typeof PersistenceContext>

const job = {
  id: 'approval',
  runId: 'run',
  canvasId: 'canvas',
  canvasNodeId: 'node',
  status: 'approved',
  kind: 'image',
  generationTaskId: 'generated',
  canvasResultState: 'waiting',
  permissionMode: 'manual',
} as AgentMediaRequest

const turn = { id: 'run', requestId: 'shot', status: 'waiting_external' } as AgentRun

function Composer({ run }: { run?: AgentRun }) {
  const meeting = useCanvasMeeting(run && [run])
  return meeting ? <button onClick={() => meeting.shoot('shot')}>shoot</button> : null
}

function Fixture({
  requests,
  run,
  task,
}: {
  requests: AgentMediaRequest[]
  run?: AgentRun
  task?: string
}) {
  const crew = useCanvasCrew(true)
  return (
    <PersistenceContext.Provider value={persistence}>
      <CanvasAgentBridgeContext.Provider
        value={{
          mediaRequests: requests,
          approve: async () => {},
          decideOperation: async () => {},
        }}
      >
        <AgentPaintProvider targets={crew.targets}>
          <CanvasMeetingContext.Provider value={crew}>
            <button onClick={crew.meet}>meet</button>
            <Composer run={run} />
          </CanvasMeetingContext.Provider>
          {task && <PaintTarget taskKey={'node/' + task} status="processing" />}
        </AgentPaintProvider>
      </CanvasAgentBridgeContext.Provider>
    </PersistenceContext.Provider>
  )
}

describe('Agent meeting on the canvas', () => {
  let root: Root, host: HTMLDivElement
  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true)
    host = document.createElement('div')
    root = createRoot(host)
  })
  afterEach(() => {
    act(() => root.unmount())
    vi.unstubAllGlobals()
  })
  const render = (requests: AgentMediaRequest[], run?: AgentRun, task?: string) =>
    act(() => root.render(<Fixture requests={requests} run={run} task={task} />))
  function shoot() {
    act(() => host.querySelector('button')!.click())
    act(() => host.querySelectorAll('button')[1].click())
  }
  it('keeps the crew anchored to the Agent orb while the meeting entry is hidden', () => {
    const editor = createCanvasEditor()
    const entry = createRef<HTMLButtonElement>()
    function Launcher({ meeting }: { meeting: boolean }) {
      const crew = useCanvasCrew(true)
      return (
        <EditorContext.Provider value={editor}>
          <PersistenceContext.Provider value={persistence}>
            <CanvasMeetingContext.Provider value={{ ...crew, entry, meeting: meeting ? {} : null }}>
              <CanvasAgentLauncher userId="user" greetingName="user" />
            </CanvasMeetingContext.Provider>
          </PersistenceContext.Provider>
        </EditorContext.Provider>
      )
    }
    act(() => root.render(<Launcher meeting={false} />))
    const orb = host.querySelector('[aria-controls="ogc-canvas-assistant"]')
    expect(orb).not.toBeNull()
    expect(host.querySelectorAll('button')).toHaveLength(1)
    expect(entry.current).toBe(orb)
    act(() => root.render(<Launcher meeting />))
    expect(entry.current?.textContent).toBe('散会')
    act(() => root.render(<Launcher meeting={false} />))
    expect(entry.current).toBe(orb)
  })
  it('waits for the submitted run, approval and the bound node task, in either arrival order', () => {
    render([])
    shoot()
    render([job], { ...turn, requestId: 'another' }, 'generated')
    expect(host.textContent).toBe('meetshoot')
    render([{ ...job, status: 'pending' }], { ...turn, status: 'waiting_approval' }, 'generated')
    expect(host.querySelector('div')).toBeNull()
    render([job], turn)
    expect(host.textContent).toBe('meetshoot')
    render([job], turn, 'generated')
    expect(host.textContent).toBe('meet')
    expect(host.querySelector('div')).toBeTruthy()
    render([], turn, 'generated')
    shoot()
    expect(host.textContent).toBe('meetshoot')
    render([job], turn, 'generated')
    expect(host.textContent).toBe('meet')
  })
  it('does not animate manual generation or manual reruns of a former Agent node', () => {
    render([], undefined, 'manual')
    expect(host.querySelector('div')).toBeNull()
    render([job], undefined, 'generated')
    expect(host.querySelector('div')).toBeTruthy()
    render([job], undefined, 'manual')
    expect(host.querySelector('div')).toBeNull()
  })
  it('only matches approved image tasks of the current canvas, even with manual approval', () => {
    expect(agentPaintJobs('canvas', [job]).get('node/generated')).toEqual({
      runId: 'run',
      ownerRunId: 'run',
      role: 'main',
    })
    const directed = { ...job, crewAgentId: 'art_direction' as const, crewRunId: 'child' }
    expect(agentPaintJobs('canvas', [directed]).get('node/generated')).toEqual({
      runId: 'run',
      ownerRunId: 'child',
      role: 'art_direction',
    })
    for (const patch of [
      { crewRunId: 'orphan' },
      { crewAgentId: 'art_direction' },
      { crewRunId: 'child', crewAgentId: 'main' },
      { crewRunId: 'child', crewAgentId: 'unknown' },
      { canvasId: 'other' },
      { canvasNodeId: undefined },
      { kind: 'video' },
      { status: 'rejected' },
      { canvasResultState: 'superseded' },
      { canvasResultState: 'deleted' },
      { canvasResultState: 'saved' },
      { generation: { id: 'different' } },
      { generationTaskId: null },
    ])
      expect(agentPaintJobs('canvas', [{ ...job, ...patch } as AgentMediaRequest]).size).toBe(0)
  })
  it('dismisses after a text reply, stop or failed run without dispatching work', () => {
    for (const patch of [{ status: 'succeeded' }, { status: 'failed' }, { stopRequested: true }]) {
      render([])
      shoot()
      render([], { ...turn, ...patch } as AgentRun)
      expect(host.textContent).toBe('meet')
      expect(host.querySelector('div')).toBeNull()
    }
  })
})
