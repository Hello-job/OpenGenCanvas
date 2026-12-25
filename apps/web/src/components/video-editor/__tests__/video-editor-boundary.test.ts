import { readFileSync, readdirSync } from 'node:fs'
import { join, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

it('keeps the reusable editor independent of application features and stores', () => {
  const directory = fileURLToPath(new URL('../', import.meta.url))
  const files = readdirSync(directory, {
    encoding: 'utf8',
    recursive: true,
  }).filter((file) => /\.tsx?$/.test(file) && file.split(sep)[0] !== '__tests__')
  for (const file of files) {
    const filePath = join(directory, file)
    const source = readFileSync(filePath, 'utf8')
    expect(source).not.toMatch(/from\s+["'][^"']*(?:features\/|state\/|zustand|@xyflow)/)
  }
})
