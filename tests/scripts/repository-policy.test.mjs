import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pathViolations } from '../../scripts/repository-policy.mjs'

test('rejects misplaced tests, a catchall features directory, and competing formatters', () => {
  const paths = [
    'apps/web/src/lib/canvas/model.test.ts',
    'apps/web/tests/lib/canvas/model.test.ts',
    'apps/admin/src/pages/form.spec.tsx',
    'apps/agent-runtime/src/dispatch.test.mts',
    'apps/web/src/features/editor.tsx',
    'apps/server/internal/httpapi/models/models_test.go',
    'apps/admin/eslint.config.mjs',
    '.prettierrc',
    'biome.jsonc',
  ]
  assert.deepEqual(
    pathViolations(paths).map((issue) => issue.split(':')[0]),
    paths,
  )
})

test('allows dedicated suites, business-package tests and documentation fixtures', () => {
  assert.deepEqual(
    pathViolations([
      'apps/web/src/pages/canvas/__tests__/model.test.ts',
      'apps/admin/src/pages/admin/users/__tests__/edit-user.test.tsx',
      'apps/web/tests/fixtures/models.ts',
      'apps/agent-runtime/tests/dispatch.test.mts',
      'apps/admin/src/pages/settings/components/editor.tsx',
      'apps/server/internal/httpapi/__test__/routes_test.go',
      'apps/server/internal/canvas/save_test.go',
      'docs/research/example/eslint.config.mjs',
      '.oxfmtrc.json',
    ]),
    [],
  )
})
