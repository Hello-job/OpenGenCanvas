import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'
import { defaultAvatarSrc } from '@opengencanvas/client/lib/auth/avatar'

it('keeps the v1 assignments stable and ships every assigned image at thumbnail size', () => {
  const paths = new Set(Array.from({ length: 64 }, (_, i) => defaultAvatarSrc(`user-${i}`)))
  expect([...paths].sort()).toEqual([
    '/avatars/soft-m-v1/thumbnails/blue.png',
    '/avatars/soft-m-v1/thumbnails/lilac.png',
    '/avatars/soft-m-v1/thumbnails/mint.png',
    '/avatars/soft-m-v1/thumbnails/peach.png',
    '/avatars/soft-m-v1/thumbnails/rose.png',
    '/avatars/soft-m-v1/thumbnails/stone.png',
  ])
  for (const path of paths) {
    const bytes = readFileSync(
      new URL(`../../../../../../packages/ui/public${path}`, import.meta.url),
    )
    expect(bytes.subarray(1, 4).toString()).toBe('PNG')
    expect([bytes.readUInt32BE(16), bytes.readUInt32BE(20)]).toEqual([128, 128])
    expect(bytes.length).toBeLessThan(20_000)
  }
})
