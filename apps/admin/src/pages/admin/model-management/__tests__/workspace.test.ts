import { expect, it } from 'vitest'
import { groupModelsByChannel, modelWorkspaceSearch } from '../utils/workspace'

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
