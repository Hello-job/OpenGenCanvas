import { expect, it } from 'vitest'
import { collaborationPalette } from '@/constants/collaboration'
import { collaboratorColor } from '@/pages/canvas/editor/collaboration-colors'

const peers = collaborationPalette.map((_, i) => ({ userId: `user-${i}` }))

it('resolves colour collisions consistently across sessions and roster order', () => {
  const reordered = [peers[0], ...peers].reverse()
  const colors = peers.map(({ userId }) => collaboratorColor(userId, peers))
  expect(new Set(colors).size).toBe(peers.length)
  expect(peers.map(({ userId }) => collaboratorColor(userId, reordered))).toEqual(colors)
})

it('uses a stable fallback for cursors arriving before sync and for larger teams', () => {
  const members = [...peers, { userId: 'new' }]
  const colors = members.map(({ userId }) => collaboratorColor(userId, members))
  expect(new Set(colors).size).toBe(collaborationPalette.length)
  expect(collaboratorColor('new', [])).toBe(collaboratorColor('new', [{ userId: 'new' }]))
})

it('keeps black names legible on every member colour in both themes', () => {
  for (const color of collaborationPalette) {
    const [r, g, b] = [1, 3, 5].map((offset) => {
      const channel = Number.parseInt(color.slice(offset, offset + 2), 16) / 255
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
    })
    const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b
    expect((luminance + 0.05) / 0.05).toBeGreaterThanOrEqual(4.5)
  }
})
