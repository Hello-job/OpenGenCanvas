import { expect, it } from 'vitest'
import { channelRequestTotal, groupModelsByChannel, modelWorkspaceSearch } from '../utils/workspace'

it('keeps each channel in server order when the directory mixes channels', () => {
  const a = { id: 'a', connectionId: 'one' }
  const b = { id: 'b', connectionId: 'two' }
  const c = { id: 'c', connectionId: 'one' }
  const directory = [a, b, c]
  const groups = groupModelsByChannel(directory)
  expect(groups.get('one')).toEqual([a, c])
  expect(groups.get('two')).toEqual([b])
  expect(directory).toEqual([a, b, c])
})

it('accepts model search links and ignores invalid filter types', () => {
  expect(modelWorkspaceSearch({ connection: 'one', model: 'a' })).toEqual({
    connection: 'one',
    model: 'a',
  })
  expect(modelWorkspaceSearch({ connection: ['one'], model: { id: 'a' } })).toEqual({
    connection: undefined,
    model: undefined,
  })
})

it('counts channel traffic once, distinguishing missing statistics from zero calls', () => {
  const channels = [{ id: 'one' }, { id: 'two' }]
  const traffic = new Map([
    ['one', { requests24h: 0 }],
    ['model', { requests24h: 9 }],
  ])
  expect(channelRequestTotal(channels)).toBeUndefined()
  expect(channelRequestTotal(channels, traffic)).toBeUndefined()
  expect(channelRequestTotal(channels.slice(0, 1), traffic)).toBe(0)
  traffic.set('two', { requests24h: 9 })
  expect(channelRequestTotal(channels, traffic)).toBe(9)
})
