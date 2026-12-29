// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest'
import {
  migrateBrowserStorage,
  previousStoragePrefix,
} from '@opengencanvas/client/services/browser-storage-upgrade'

afterEach(() => {
  vi.restoreAllMocks()
  localStorage.clear()
  sessionStorage.clear()
})

it('moves preferences and pending IDs once without replacing newer data', () => {
  const old = previousStoragePrefix
  localStorage.setItem(old + ':theme', 'light')
  localStorage.setItem('opengencanvas:theme', 'dark')
  localStorage.setItem(old + '.video.prompts.1', 'draft')
  sessionStorage.setItem(old + ':agent:pending:user', 'request')
  sessionStorage.setItem('other:' + old + ':theme', 'unrelated')

  migrateBrowserStorage()
  expect(localStorage.getItem('opengencanvas:theme')).toBe('dark')
  expect(localStorage.getItem('opengencanvas.video.prompts.1')).toBe('draft')
  expect(sessionStorage.getItem('opengencanvas:agent:pending:user')).toBe('request')
  expect(sessionStorage.getItem('other:' + old + ':theme')).toBe('unrelated')
  sessionStorage.removeItem('opengencanvas:agent:pending:user')
  migrateBrowserStorage()
  expect(sessionStorage.getItem('opengencanvas:agent:pending:user')).toBeNull()
})

it('keeps the source record when a browser blocks a write', () => {
  const key = previousStoragePrefix + ':canvas:user:1'
  sessionStorage.setItem(key, 'draft-id')
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('quota')
  })
  migrateBrowserStorage()
  expect(sessionStorage.getItem(key)).toBe('draft-id')
})
