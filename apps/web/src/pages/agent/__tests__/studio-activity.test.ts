import { it, expect } from 'vitest'
import type {
  AgentRun,
  AgentRunDetail,
  AgentStep,
  AgentMediaRequest,
} from '@opengencanvas/client/types/agent'
import { studioFrame, type StudioSource } from '../utils/studio-activity'
import { createStudioMotion, pages, roomMembers } from '../utils/studio-motion'

type Child = NonNullable<AgentRunDetail['delegations']>[number]
const root = {
  id: 'R',
  rootRunId: 'R',
  agentId: 'main',
  sessionId: 'S',
  eventCursor: 2,
  status: 'running',
  phase: 'model',
} as AgentRun
function child(id = 'D', role = 'code', status: AgentRun['status'] = 'running'): Child {
  return {
    id,
    stepId: 9,
    title: 'PRIVATE',
    parentRunId: 'R',
    childRunId: id + '-child',
    run: {
      ...root,
      id: id + '-child',
      parentRunId: 'R',
      sessionId: id + '-private',
      status,
      agentId: role,
    },
    steps: [],
    interactions: [],
    publications: [],
    projectId: null,
    createdAt: '',
  }
}
function source(
  delegations: Child[] = [],
  overrides: Partial<AgentRun> = {},
  steps: AgentStep[] = [],
): StudioSource {
  const run = { ...root, ...overrides }
  return { run, detail: { run, delegations, steps, messages: [] }, media: [], stale: false }
}

it('uses the live step and safe activity keys, including solo and unknown tools', () => {
  for (const [name, expected] of [
    ['code_run', 'coding'],
    ['feishu_read_document', 'reading'],
    ['ogc_propose_edits', 'drawing'],
    ['some_plugin', 'working'],
  ]) {
    const frame = studioFrame(
      source([], {}, [
        {
          name,
          kind: 'tool',
          outcome: 'pending',
          reasoningText: 'PRIVATE',
          previewText: 'PRIVATE',
        } as AgentStep,
      ]),
    )
    expect(frame.workers).toEqual([{ id: 'R', role: 'main', activity: expected }])
    expect(JSON.stringify(frame)).not.toContain('PRIVATE')
    expect(frame.handoffs).toEqual([])
  }
})

it('accepts only scoped and successful deliveries, never exposes payloads or assigns by position', () => {
  const art = { ...child('art', 'art_direction', 'succeeded'), direction: 'PRIVATE IMAGE' }
  const code = child('code', 'code', 'succeeded')
  code.publications = [
    { runId: 'code-child', files: [{ path: 'PRIVATE source', url: 'PRIVATE URL' }] },
  ] as Child['publications']
  const frame = studioFrame(
    source([
      art,
      code,
      child('none', 'code', 'succeeded'),
      { ...art, id: 'wrong', childRunId: 'other' },
      { ...art, parentRunId: 'invalid' },
      { ...child('bad', 'storyboard', 'failed'), direction: 'PRIVATE' },
    ]),
  )
  expect(frame.workers).toHaveLength(5)
  expect(frame.handoffs).toEqual([
    { key: 'art', from: 'art-child', to: 'R' },
    { key: 'code', from: 'code-child', to: 'R' },
  ])
  expect(JSON.stringify(frame)).not.toContain('PRIVATE')
  expect(pages(frame)).toBe(2)
  expect(roomMembers(frame, 1).map((w) => w.id)).toEqual(['R', 'none-child', 'bad-child'])
})

it('requires the matching parent tool receipt for a drama draft', () => {
  const draft = child('draft', 'storyboard', 'succeeded')
  const step = {
    id: 9,
    name: 'delegate_short_drama',
    kind: 'tool',
    status: 'completed',
    outcome: 'success',
    result: {
      details: {
        complete: true,
        delegationId: 'draft',
        childRunId: 'draft-child',
        draft: { content: 'PRIVATE' },
      },
    },
  } as unknown as AgentStep
  expect(studioFrame(source([draft], {}, [step])).handoffs).toHaveLength(1)
  expect(studioFrame(source([draft], {}, [{ ...step, outcome: 'error' }])).handoffs).toHaveLength(0)
  expect(studioFrame(source([draft], {}, [{ ...step, id: 10 }])).handoffs).toHaveLength(0)
})

it('matches active generation to its exact crew run, task and session', () => {
  const camera = child('cam', 'cinematography', 'succeeded')
  const src = source([camera], { status: 'waiting_external' })
  const media = {
    runId: 'R',
    sessionId: 'S',
    crewRunId: 'cam-child',
    crewAgentId: 'cinematography',
    status: 'approved',
    kind: 'video',
    generationTaskId: 'video',
    generation: { id: 'video', status: 'processing', prompt: 'PRIVATE' },
  } as AgentMediaRequest
  const frame = studioFrame({ ...src, media: [media] })
  expect(frame.workers.map((w) => w.activity)).toEqual(['waiting', 'filming'])
  for (const edit of [
    { generationTaskId: 'other' },
    { sessionId: 'other' },
    { status: 'cancelled' },
    { canvasResultState: 'superseded' },
    { crewRunId: 'other' },
  ]) {
    expect(
      studioFrame({ ...src, media: [{ ...media, ...edit } as AgentMediaRequest] }).workers[1]
        .activity,
    ).toBe('done')
  }
  expect(JSON.stringify(frame)).not.toContain('PRIVATE')
  expect(frame.handoffs).toHaveLength(0)
})

it('stays busy without inventing progress, then meets once per receipt, even with repeated snapshots', () => {
  const tick = createStudioMotion()
  const active = studioFrame(source([child()]))
  const delivered = studioFrame(
    source([{ ...child('D', 'code', 'succeeded'), direction: 'PRIVATE' }]),
  )
  for (let i = 0; i < 1200; i++) expect(tick(active, 0, 60).pass).toBeUndefined()
  expect(tick(active, 0, 60).people.every((p) => p.pose.action === 'work')).toBe(true)
  const contacts = []
  for (let i = 0; i < 100; i++) {
    const view = tick(delivered, 0, 50)
    if (view.people[0].pose.action === 'receive') {
      contacts.push([view.people[1].pose.action, view.people[0].pose.x - view.people[1].pose.x])
    }
  }
  expect(contacts.length).toBeGreaterThan(0)
  expect(contacts.every(([action, gap]) => action === 'give' && gap === 5)).toBe(true)
  expect(tick(delivered, 0, 50).pass).toBeUndefined()
  expect(createStudioMotion()(delivered, 0, 50).pass).toBeUndefined()
})

it('drops pending gestures on stop, failure, disconnect and run change without replay on recovery', () => {
  const active = studioFrame(source([child()]))
  const src = source([{ ...child('D', 'art_direction', 'succeeded'), direction: 'PRIVATE' }])
  const delivered = studioFrame(src)
  for (const next of [
    studioFrame({ ...src, stale: true }),
    studioFrame({ ...src, run: { ...root, stopRequested: true } }),
    studioFrame(source([], { status: 'failed' })),
    studioFrame(source([], { status: 'cancelled' })),
    studioFrame(source([], { id: 'another' })),
  ]) {
    const tick = createStudioMotion()
    tick(active, 0, 50)
    expect(tick(delivered, 0, 50).pass).toBeDefined()
    expect(tick(next, 0, 50).pass).toBeUndefined()
    expect(tick(delivered, 0, 50).pass).toBeUndefined()
  }
  expect(studioFrame(source([], { status: 'waiting_input' })).workers[0].activity).toBe('approval')
  expect(studioFrame({ ...src, run: { ...root, sessionId: 'another' } }).workers).toHaveLength(1)
})
it('meets a newly assigned child and waits for evidence before a return gesture', () => {
  const tick = createStudioMotion()
  tick(studioFrame(source()), 0, 50)
  const delegated = studioFrame(source([child('C')]))
  expect(tick(delegated, 0, 50).pass).toMatchObject({ from: 'R', to: 'C-child', assignment: true })
  for (let i = 0; i < 100; i++) tick(delegated, 0, 50)
  expect(tick(delegated, 0, 50).pass).toBeUndefined()
  const noResult = studioFrame(source([child('C', 'code', 'succeeded')]))
  expect(tick(noResult, 0, 50).pass).toBeUndefined()
  const published = child('C', 'code', 'succeeded')
  published.publications = [{ runId: 'C-child', files: [{ id: 'file' }] }] as Child['publications']
  expect(tick(studioFrame(source([published])), 0, 50).pass).toMatchObject({
    from: 'C-child',
    to: 'R',
  })
})

it('queues simultaneous deliveries, drops stale ones, and supports motion-free snapshots', () => {
  const parallel = studioFrame(source([child('A'), child('B')]))
  const completed = studioFrame(
    source(
      ['A', 'B'].map((id) => ({
        ...child(id, 'art_direction', 'succeeded'),
        direction: 'private',
      })),
    ),
  )
  const tick = createStudioMotion()
  tick(parallel, 0, 10)
  const owners = new Set<string>()
  for (let i = 0; i < 190; i++) {
    const from = tick(completed, 0, 50).pass?.from
    if (from) owners.add(from)
  }
  expect([...owners]).toEqual(['A-child', 'B-child'])
  const still = tick(parallel, 0, 0, true)
  expect(still.people.every((p) => p.pose.action === 'work')).toBe(true)
  expect(tick(completed, 0, 0, true).pass).toBeUndefined()
  expect(tick(completed, 0, 50).pass).toBeUndefined()
})

it('briefs a pair once, then keeps both at work while the lead takes a break', () => {
  const tick = createStudioMotion()
  tick(studioFrame(source()), 0, 10)
  const cast = child('A', 'character_design')
  const board = child('B', 'storyboard')
  const frame = studioFrame(source([cast, board], { status: 'waiting_external' }))
  tick(studioFrame(source([cast])), 0, 50)
  const views = Array.from({ length: 270 }, () => tick(frame, 0, 50))
  const contact = views.findIndex((v) => v.people[0].pose.action === 'give')
  const working = views.findIndex((v) => v.people.some((p) => p.pose.action === 'work'))
  expect(contact).toBeGreaterThanOrEqual(0)
  expect(working).toBeGreaterThan(contact)
  const [lead, left, right] = views[contact].people.map((p) => p.pose)
  expect([left.action, right.action]).toEqual(['receive', 'receive'])
  expect([lead.x - left.x, right.x - lead.x]).toEqual([5, 5])
  const active = views.slice(working)
  expect(
    active.every((v) => !v.pass && v.people.slice(1).every((p) => p.pose.action === 'work')),
  ).toBe(true)
  expect(new Set(active.map((v) => v.people[0].pose.action))).toEqual(
    new Set(['idle', 'walk', 'coffee', 'browse']),
  )
  const receipt = studioFrame(
    source([{ ...cast, direction: 'private', run: { ...cast.run, status: 'succeeded' } }, board]),
  )
  expect(tick(receipt, 0, 50).people[0].pose.action).toBe('walk')
  expect(tick(frame, 0, 0, true).people[0].pose.action).toBe('idle')
})

it('keeps a late assignment in the aisle until the current return is complete', () => {
  const tick = createStudioMotion()
  tick(studioFrame(source([child('A')])), 0, 50)
  const frame = studioFrame(
    source([{ ...child('A', 'art_direction', 'succeeded'), direction: 'draft' }, child('B')]),
  )
  const views = Array.from({ length: 160 }, () => tick(frame, 0, 50))
  const waiting = views.filter((v) => v.pass?.from === 'A-child')
  expect(waiting.length).toBeGreaterThan(0)
  expect(waiting.every((v) => v.people[2].pose.action === 'await')).toBe(true)
  const actions = views.map((v) => v.people[2].pose.action)
  expect(actions.indexOf('receive')).toBeGreaterThan(0)
  expect(actions.indexOf('work')).toBeGreaterThan(actions.indexOf('receive'))
  expect(actions.slice(actions.indexOf('work')).every((a) => a === 'work')).toBe(true)
})
