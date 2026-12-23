import { createHash } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const sourceUrl = 'https://open.feishu.cn/api/tools/scope/list'
const response = await fetch(sourceUrl, { signal: AbortSignal.timeout(20000), redirect: 'error' })
if (!response.ok) throw new Error(`Feishu catalog HTTP ${response.status}`)
const body = await response.text()
if (Buffer.byteLength(body) > 4 * 1024 * 1024) throw new Error('Feishu catalog exceeds 4 MiB')
const result = JSON.parse(body)
if (result.code !== 0 || !Array.isArray(result.data?.scopes) || !result.data.scopes.length)
  throw new Error('Invalid Feishu catalog')
const businesses = new Map(result.data.bizInfos.map((item) => [item.name, item.desc]))
const names = new Set()
const entries = result.data.scopes
  .map((item) => {
    if (
      typeof item.name !== 'string' ||
      !item.name ||
      names.has(item.name) ||
      typeof item.desc !== 'string' ||
      !Array.isArray(item.supportIdentityTypes)
    )
      throw new Error('Invalid or duplicate permission')
    names.add(item.name)
    return {
      scope: item.name,
      label: item.desc,
      business: item.bizTag,
      businessName: businesses.get(item.bizTag) ?? item.bizTag,
      identities: [1, 2]
        .filter((type) => item.supportIdentityTypes.includes(type))
        .map((type) => (type === 1 ? 'user' : 'tenant')),
      offline: item.tags.includes('offline'),
      historical: item.tags.includes('history'),
    }
  })
  .sort((left, right) => left.scope.localeCompare(right.scope, 'en'))
const version = createHash('sha256').update(JSON.stringify(entries)).digest('hex')
const catalog = { version, sourceUrl, fetchedAt: new Date().toISOString(), entries }
const directory = fileURLToPath(
  new URL('../apps/server/internal/integrations/feishu/catalog/', import.meta.url),
)
await mkdir(directory, { recursive: true })
await writeFile(`${directory}/permissions.json`, `${JSON.stringify(catalog, null, 2)}\n`)
console.log(`Updated ${entries.length} Feishu permission scopes (${version.slice(0, 12)})`)
