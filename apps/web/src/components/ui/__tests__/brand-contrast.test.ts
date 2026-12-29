import { readFileSync } from 'node:fs'
import { expect, it } from 'vitest'

function luminance(rgb: string) {
  const [r, g, b] = [0, 2, 4].map((i) => {
    const channel = parseInt(rgb.slice(i, i + 2), 16) / 255
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4
  })
  return r * 0.2126 + g * 0.7152 + b * 0.0722
}

function contrast(a: string, b: string) {
  const x = luminance(a)
  const y = luminance(b)
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

function colors(css: string) {
  return Object.fromEntries(
    [...css.matchAll(/--color-([\w-]+):\s*#([\da-f]{3}|[\da-f]{6}|[\da-f]{8});/gi)].map(
      ([, name, hex]) => [name, hex.length === 3 ? [...hex].map((c) => c + c).join('') : hex],
    ),
  )
}

const theme = readFileSync(
  new URL(import.meta.resolve('@opengencanvas/ui/styles/theme.css')),
  'utf8',
)
const [base, overrides] = theme.split(/:root\[data-theme=['"]light['"]\]/)
const dark = colors(base)
const light = { ...dark, ...colors(overrides) }

it.each([
  ['dark', dark],
  ['light', light],
] as const)('keeps generation buttons legible and controls neutral in %s mode', (_, palette) => {
  expect(palette.brand).toBe('8338ff')
  expect(palette['brand-foreground']).toBe('ffffff')
  for (const state of ['brand', 'brand-hover', 'brand-active']) {
    expect(contrast(palette[state], palette['brand-foreground'])).toBeGreaterThanOrEqual(4.5)
  }
  for (const role of ['soft', 'selection', 'accent', 'primary', 'media-guide']) {
    expect(palette[role]).toMatch(/^([\da-f]{2})\1\1([\da-f]{2})?$/)
  }
  for (const surface of ['workspace', 'field', 'panel', 'popover']) {
    expect(contrast(palette.soft, palette[surface])).toBeGreaterThanOrEqual(3)
  }
})

it('uses the neutral soft color for keyboard focus across themes', () => {
  expect(theme.match(/--color-ring:[^;]+;/g)).toEqual(['--color-ring: var(--color-soft);'])
})

it('keeps media guides visible over both black and white', () => {
  expect(light['media-guide']).toBe(dark['media-guide'])
  for (const pixel of ['000000', 'ffffff']) {
    expect(contrast(dark['media-guide'], pixel)).toBeGreaterThanOrEqual(3)
  }
})
