import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const frontend = /^apps\/(?:web|admin|agent-runtime|scene-runtime)\/src\//
const frontendApp = /^apps\/(?:web|admin)\/(?:src|tests)\//
const jsTest = /\.(?:test|spec)\.[cm]?[jt]sx?$/
const moduleTest = /^apps\/(?:web|admin)\/src\/.+\/__tests__\/.*\.test\.tsx?$/
const frontendFeatures = /^apps\/(?:web|admin)\/src\/features\//
const httpAPI = 'apps/server/internal/httpapi/'
const competingConfig =
  /^(?:\.(?:eslintrc|prettierrc)(?:\.[\w-]+)?|(?:eslint|prettier)\.config\.[\w-]+|biome\.jsonc?)$/

export function pathViolations(paths) {
  const issues = []
  for (const path of paths) {
    const isFrontend = frontend.test(path)
    if (jsTest.test(path)) {
      if (frontendApp.test(path) && !moduleTest.test(path)) {
        issues.push(`${path}: move the test to the module's __tests__ directory`)
      } else if (isFrontend && !frontendApp.test(path)) {
        issues.push(`${path}: move the test to the application's tests directory`)
      }
    }
    if (frontendFeatures.test(path)) {
      issues.push(`${path}: put feature code in the existing pages, components or domain lib`)
    }
    if (
      path.startsWith(httpAPI) &&
      path.endsWith('_test.go') &&
      !path.startsWith(`${httpAPI}__test__/`)
    ) {
      issues.push(`${path}: put HTTP tests in internal/httpapi/__test__`)
    }
    if (
      !path.startsWith('docs/') &&
      !path.startsWith('apps/server/') &&
      competingConfig.test(path.split('/').at(-1))
    ) {
      issues.push(`${path}: use the root Oxlint and Oxfmt configuration`)
    }
  }
  return issues
}

if (import.meta.main) {
  const root = fileURLToPath(new URL('..', import.meta.url))
  const paths = execFileSync('git', ['ls-files', '-z', '-c', '-o', '--exclude-standard'], {
    cwd: root,
    encoding: 'utf8',
  }).split('\0')
  const issues = pathViolations(
    [...new Set(paths)].filter((path) => path && existsSync(join(root, path))),
  )
  if (issues.length > 0) {
    console.error(issues.join('\n'))
    process.exitCode = 1
  }
}
