import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { RelayIcon } from '../components/channels/relay-icon'

const root = new URL('../../../../../../../', import.meta.url)

it('ships a local, attributed logo for every built-in relay', () => {
  const dir = new URL('apps/server/internal/relay/plugins/', root)
  const { files } = JSON.parse(
    readFileSync(new URL('docs/licenses/provider-icons-manifest.json', root), 'utf8'),
  )
  for (const file of readdirSync(dir).filter((f) => f.endsWith('.json'))) {
    const { id, name, baseUrl } = JSON.parse(readFileSync(new URL(file, dir), 'utf8'))
    const plugin = { id, name, baseUrl, builtin: true, models: [], revision: 'test' }
    const html = renderToStaticMarkup(<RelayIcon plugin={plugin} name={name} />)
    const icon = `${id}.png`
    expect(html).toContain(`/provider-icons/${icon}`)
    const png = readFileSync(new URL(`apps/admin/public/provider-icons/${icon}`, root))
    expect(createHash('sha256').update(png).digest('hex')).toBe(files[icon].sha256)
  }
})

it('shows embedded community logos and falls back to the channel initial', () => {
  const plugin = {
    id: 'local-example',
    name: '自定义渠道',
    builtin: false,
    baseUrl: 'https://relay.example.com/v1',
    models: [],
    revision: 'test',
  }
  const fallback = renderToStaticMarkup(<RelayIcon plugin={plugin} name={plugin.name} />)
  expect(fallback).toContain('>自</span>')
  const withLogo = { ...plugin, logoPng: 'iVBORw0KGgo=' }
  const html = renderToStaticMarkup(<RelayIcon plugin={withLogo} name={plugin.name} />)
  expect(html).toContain('src="data:image/png;base64,iVBORw0KGgo="')
  expect(html).not.toContain('relay.example.com')
})
