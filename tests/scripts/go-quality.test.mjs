import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  buildBaseline,
  classifyIssues,
  issueIdentity,
  toolVersion,
} from '../../scripts/go-quality.mjs'

function issue(linter, text, source, line = 10, filename = 'internal/example/example.go') {
  return {
    FromLinter: linter,
    Text: text,
    SourceLines: [source],
    Pos: { Filename: filename, Line: line, Column: 1 },
  }
}

const longLine = issue(
  'lll',
  'The line is 140 characters long, which exceeds the maximum of 120 characters.',
  'return existingLongExpression',
)

test('moving a recorded issue does not hide a changed line or an issue in another file', () => {
  const baseline = buildBaseline([longLine])
  assert.deepEqual(
    classifyIssues([{ ...longLine, Pos: { ...longLine.Pos, Line: 200 } }], baseline),
    [],
  )
  assert.equal(
    classifyIssues([{ ...longLine, SourceLines: ['return newLongExpression'] }], baseline).length,
    1,
  )
  assert.equal(
    classifyIssues([{ ...longLine, Pos: { ...longLine.Pos, Filename: 'new.go' } }], baseline)
      .length,
    1,
  )
})

test('copying an existing problematic line cannot reuse its allowance twice', () => {
  const baseline = buildBaseline([longLine])
  assert.equal(classifyIssues([longLine, longLine], baseline).length, 1)
})

test('function complexity may decrease but cannot grow beyond its recorded value', () => {
  const complexity = (value) =>
    issue(
      'gocognit',
      `cognitive complexity ${value} of func \`execute\` is high (> 25)`,
      'func execute() {',
    )
  const baseline = buildBaseline([complexity(40)])
  assert.deepEqual(classifyIssues([complexity(30)], baseline), [])
  assert.equal(classifyIssues([complexity(41)], baseline).length, 1)
})

test('function length and statement count have separate limits', () => {
  const length = (value) =>
    issue('funlen', `Function 'execute' is too long (${value} > 100)`, 'func execute() {')
  const statements = issue(
    'funlen',
    "Function 'execute' has too many statements (61 > 60)",
    'func execute() {',
  )
  const baseline = buildBaseline([length(150)])
  assert.deepEqual(classifyIssues([length(120)], baseline), [])
  assert.equal(classifyIssues([length(151)], baseline).length, 1)
  assert.equal(classifyIssues([statements], baseline).length, 1)
})

test('nolint hygiene cannot be grandfathered into the baseline', () => {
  const suppression = issue('nolintlint', 'missing explanation', '//nolint:lll')
  const baseline = buildBaseline([suppression])
  assert.equal(classifyIssues([suppression], baseline).length, 1)
})

test('forbidden APIs cannot get an allowance in the Go baseline', () => {
  const diagnostic = issue('forbidigo', 'use a Goose migration', 'db.AutoMigrate(&model{})')
  assert.deepEqual(buildBaseline([diagnostic]).issues, {})
  const { file, linter, hash } = issueIdentity(diagnostic)
  const baseline = { issues: { [file]: { [linter]: { [hash]: [1, 0] } } } }
  assert.deepEqual(classifyIssues([diagnostic], baseline), [diagnostic])
})

test('pruning records only remaining issues and lowers complexity ceilings', () => {
  const complexity = issue(
    'gocognit',
    'cognitive complexity 30 of func `execute` is high (> 25)',
    'func execute() {',
  )
  const pruned = buildBaseline([complexity])
  assert.equal(classifyIssues([longLine], pruned).length, 1)
  const worse = { ...complexity, Text: complexity.Text.replace('30', '31') }
  assert.equal(classifyIssues([worse], pruned).length, 1)
})

function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), 'opengencanvas-go-quality-test-'))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  mkdirSync(join(directory, 'scripts'), { recursive: true })
  mkdirSync(join(directory, 'apps/server'), { recursive: true })
  copyFileSync(
    new URL('../../scripts/go-quality.mjs', import.meta.url),
    join(directory, 'scripts/go-quality.mjs'),
  )
  writeFileSync(join(directory, '.golangci.yml'), "version: '2'\n")
  writeFileSync(join(directory, '.golangci-baseline.json'), JSON.stringify(buildBaseline([])))
  writeFileSync(
    join(directory, 'apps/server/go.mod'),
    'module example.com/qualityfixture\n\ngo 1.26.1\n',
  )
  const tools = join(directory, '.runtime/tools/golangci-lint', `v${toolVersion}`)
  mkdirSync(tools, { recursive: true })
  writeFileSync(
    join(tools, 'golangci-lint'),
    `#!/usr/bin/env node
import { writeFileSync } from 'node:fs'
if (process.argv[2] === 'version') {
  console.log('golangci-lint has version ${toolVersion} built for a test')
} else {
  if (process.env.TEST_LINTER_ARGS) writeFileSync(process.env.TEST_LINTER_ARGS, JSON.stringify(process.argv.slice(2)))
  const report = process.argv[process.argv.indexOf('--output.json.path') + 1]
  const mode = process.env.TEST_LINTER_MODE
  if (mode === 'configuration-error') process.exit(3)
  writeFileSync(report, mode === 'invalid-json' ? '{' : JSON.stringify({ Issues: [] }))
  process.exit(mode === 'empty-error-report' ? 1 : 0)
}
`,
    { mode: 0o755 },
  )
  return directory
}

function run(directory, mode, env = {}) {
  return spawnSync(process.execPath, ['scripts/go-quality.mjs', mode], {
    cwd: directory,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
}

test(
  'default lint explicitly includes underscore-prefixed HTTP tests',
  { skip: process.platform === 'win32' },
  (t) => {
    const directory = fixture(t)
    mkdirSync(join(directory, 'apps/server/internal/httpapi/__test__'), { recursive: true })
    const output = join(directory, 'lint-args.json')
    const result = run(directory, 'lint', { TEST_LINTER_ARGS: output })
    assert.equal(result.status, 0, result.stderr)
    const args = JSON.parse(readFileSync(output, 'utf8'))
    assert.ok(args.includes('./...'))
    assert.ok(args.includes('./internal/httpapi/__test__'))
  },
)

test(
  'linter failures, invalid JSON and empty failure reports never pass as clean',
  { skip: process.platform === 'win32' },
  (t) => {
    const directory = fixture(t)
    for (const mode of ['configuration-error', 'invalid-json', 'empty-error-report']) {
      const result = run(directory, 'lint', { TEST_LINTER_MODE: mode })
      assert.equal(result.status, 1, `${mode}: ${result.stdout} ${result.stderr}`)
    }
  },
)

test(
  'pre-commit checks the staged source even when the working tree was fixed',
  { skip: process.platform === 'win32' },
  (t) => {
    const directory = fixture(t)
    writeFileSync(
      join(directory, 'apps/server/example.go'),
      'package fixture\nfunc Answer()int{return 42}\n',
    )
    for (const args of [
      ['init', '-q'],
      ['add', 'apps/server', '.golangci.yml', '.golangci-baseline.json'],
    ]) {
      const git = spawnSync('git', args, { cwd: directory, encoding: 'utf8' })
      assert.equal(git.status, 0, git.stderr)
    }
    writeFileSync(
      join(directory, 'apps/server/example.go'),
      'package fixture\n\nfunc Answer() int { return 42 }\n',
    )
    assert.equal(run(directory, 'format-check').status, 0)
    const staged = run(directory, 'staged')
    assert.equal(staged.status, 1)
    assert.match(staged.stderr, /Go files need formatting/)
    const add = spawnSync('git', ['add', 'apps/server/example.go'], { cwd: directory })
    assert.equal(add.status, 0)
    const fixed = run(directory, 'staged')
    assert.equal(fixed.status, 0, `${fixed.stdout} ${fixed.stderr}`)
  },
)
