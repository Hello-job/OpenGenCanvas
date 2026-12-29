import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { destinations, navigation } from '../navigation'
import { NavigationIcon } from '../navigation-icons'

it('gives each admin destination its own two-tone icon and a searchable group', () => {
  const paths = new Set(destinations.map((row) => row.to))
  const glyphs = destinations.map((row) => renderToStaticMarkup(<NavigationIcon name={row.icon} />))
  expect(paths.size).toBe(14)
  expect(new Set(glyphs).size).toBe(destinations.length)
  for (const icon of glyphs) {
    expect(icon).toContain('admin-icon-tint')
    expect(icon).toContain('aria-hidden="true"')
  }
  expect(destinations.every((row) => row.label && row.group)).toBe(true)
})

it('keeps the same navigation order in the rail and drawer with one direct log link', () => {
  expect(navigation.map(({ items }) => items.map(({ to }) => to))).toEqual([
    ['/providers', '/logical-models', '/credit-prices'],
    ['/call-logs'],
    ['/users', '/credits', '/settings/announcement'],
    ['/skills', '/image-templates', '/tool-media', '/ecommerce', '/agent'],
    ['/settings/runtime-policy', '/settings/storage'],
  ])
})
