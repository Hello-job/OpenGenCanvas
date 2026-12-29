#!/usr/bin/env node

import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

export const toolVersion = '2.13.2'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const baselineName = '.golangci-baseline.json'
const configName = '.golangci.yml'
const mandatoryLinters = new Set(['forbidigo', 'nolintlint'])

function command(program, args, options = {}) {
  const result = spawnSync(program, args, {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 32 * 1024 * 1024,
    ...options,
  })
  if (result.error) throw result.error
  if (result.signal) throw new Error(`${program} stopped by ${result.signal}`)
  return result
}

function requireSuccess(result, description) {
  if (result.status !== 0) {
    throw new Error(`${description}\n${result.stderr || result.stdout}`)
  }
  return result.stdout
}

function goFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.name.startsWith('.') || entry.name === 'vendor') return []
    const name = join(directory, entry.name)
    if (entry.isDirectory()) return goFiles(name)
    return entry.isFile() && name.endsWith('.go') ? [name] : []
  })
}

function format(sourceRoot, write = false) {
  const files = goFiles(join(sourceRoot, 'apps/server')).sort()
  if (!files.length) throw new Error('No Go source files found')
  const result = command('gofmt', [write ? '-w' : '-l', ...files])
  const output = requireSuccess(result, 'gofmt failed').trim()
  if (output) throw new Error(`Go files need formatting; run pnpm go:format:\n${output}`)
  console.log(write ? 'Go files formatted.' : 'Go format check passed.')
}

function ensureTool() {
  const directory = join(root, '.runtime/tools/golangci-lint', `v${toolVersion}`)
  const executable = join(
    directory,
    process.platform === 'win32' ? 'golangci-lint.exe' : 'golangci-lint',
  )
  if (existsSync(executable)) {
    const version = command(executable, ['version'])
    if (version.status === 0 && version.stdout.includes(`version ${toolVersion} `))
      return executable
  }
  mkdirSync(directory, { recursive: true })
  console.error(`Installing golangci-lint v${toolVersion} into the project cache…`)
  requireSuccess(
    command(
      'go',
      ['install', `github.com/golangci/golangci-lint/v2/cmd/golangci-lint@v${toolVersion}`],
      { env: { ...process.env, GOBIN: directory, GOTOOLCHAIN: 'local' } },
    ),
    'Installing golangci-lint failed',
  )
  return executable
}

export function issueIdentity(issue) {
  let text = issue.Text
  let metric = 0
  if (issue.FromLinter === 'lll') {
    const match = text.match(/line is (\d+) /)
    if (!match) throw new Error(`Unknown lll diagnostic: ${text}`)
    metric = Number(match[1])
    text = text.replace(/line is \d+ /, 'line is * ')
  } else if (issue.FromLinter === 'gocognit') {
    const match = text.match(/complexity (\d+) /)
    if (!match) throw new Error(`Unknown gocognit diagnostic: ${text}`)
    metric = Number(match[1])
    text = text.replace(/complexity \d+ /, 'complexity * ')
  } else if (issue.FromLinter === 'funlen') {
    const match = text.match(/\((\d+) > /)
    if (!match) throw new Error(`Unknown funlen diagnostic: ${text}`)
    metric = Number(match[1])
    text = text.replace(/\(\d+ > /, '(* > ')
  }
  const source = (issue.SourceLines ?? []).map((line) => line.trim()).join('\n')
  const hash = createHash('sha256')
    .update(JSON.stringify([text, source]))
    .digest('hex')
  return { file: issue.Pos.Filename, linter: issue.FromLinter, hash, metric }
}

export function classifyIssues(issues, baseline) {
  const seen = new Map()
  const fresh = []
  for (const issue of issues) {
    const { file, linter, hash, metric } = issueIdentity(issue)
    const key = JSON.stringify([file, linter, hash])
    const count = (seen.get(key) ?? 0) + 1
    seen.set(key, count)
    const allowance = baseline.issues[file]?.[linter]?.[hash]
    if (
      mandatoryLinters.has(linter) ||
      !allowance ||
      count > allowance[0] ||
      metric > allowance[1]
    ) {
      fresh.push(issue)
    }
  }
  return fresh
}

export function buildBaseline(issues) {
  const entries = {}
  const sorted = issues.toSorted((a, b) => {
    const left = issueIdentity(a)
    const right = issueIdentity(b)
    return `${left.file}/${left.linter}/${left.hash}`.localeCompare(
      `${right.file}/${right.linter}/${right.hash}`,
      'en',
    )
  })
  for (const issue of sorted) {
    const { file, linter, hash, metric } = issueIdentity(issue)
    if (mandatoryLinters.has(linter)) continue
    entries[file] ??= {}
    entries[file][linter] ??= {}
    const allowance = (entries[file][linter][hash] ??= [0, 0])
    allowance[0] += 1
    allowance[1] = Math.max(allowance[1], metric)
  }
  return { version: 1, toolVersion, issues: entries }
}

function readBaseline(sourceRoot) {
  const baseline = JSON.parse(readFileSync(join(sourceRoot, baselineName), 'utf8'))
  if (baseline.version !== 1 || baseline.toolVersion !== toolVersion || !baseline.issues) {
    throw new Error('Go quality baseline version does not match the pinned tool')
  }
  return baseline
}

function writeBaseline(sourceRoot, issues) {
  const json = JSON.stringify(buildBaseline(issues), null, 2)
  // Keep one [occurrence limit, metric ceiling] pair per line in this inventory.
  const compact = json.replace(/\[\n\s+(\d+),\n\s+(\d+)\n\s+\]/g, '[$1, $2]')
  writeFileSync(join(sourceRoot, baselineName), `${compact}\n`)
}

function scan(sourceRoot, pattern = './...') {
  const executable = ensureTool()
  const patterns = [pattern]
  // Go's ./... omits underscore-prefixed directories. HTTP black-box tests are
  // explicitly included so formatting, lint and CI cover the isolated suite.
  if (
    pattern === './...' &&
    existsSync(join(sourceRoot, 'apps/server/internal/httpapi/__test__'))
  ) {
    patterns.push('./internal/httpapi/__test__')
  }
  const reportDirectory = mkdtempSync(join(tmpdir(), 'opengencanvas-go-lint-'))
  const report = join(reportDirectory, 'issues.json')
  try {
    const result = command(
      executable,
      [
        'run',
        '--config',
        join(sourceRoot, configName),
        '--output.json.path',
        report,
        '--output.text.path',
        process.platform === 'win32' ? 'NUL' : '/dev/null',
        '--allow-serial-runners',
        ...patterns,
      ],
      { cwd: join(sourceRoot, 'apps/server') },
    )
    // Exit 1 means diagnostics. Configuration, loading and execution failures
    // must never be mistaken for a clean or baseline-only report.
    if (![0, 1].includes(result.status) || !existsSync(report)) {
      throw new Error(`golangci-lint failed\n${result.stderr || result.stdout}`)
    }
    const data = JSON.parse(readFileSync(report, 'utf8'))
    if (data.Report?.Error) throw new Error(`golangci-lint failed: ${data.Report.Error}`)
    if (result.status === 1 && !data.Issues?.length) {
      throw new Error(`golangci-lint failed without diagnostics\n${result.stderr || result.stdout}`)
    }
    return (data.Issues ?? []).map((issue) => ({
      ...issue,
      Pos: {
        ...issue.Pos,
        Filename: isAbsolute(issue.Pos.Filename)
          ? relative(join(sourceRoot, 'apps/server'), issue.Pos.Filename).split(sep).join('/')
          : issue.Pos.Filename.split(sep).join('/'),
      },
    }))
  } finally {
    rmSync(reportDirectory, { recursive: true, force: true })
  }
}

function lint(sourceRoot, { audit = false, prune = false, editor = false } = {}) {
  const packagePath = relative(join(root, 'apps/server'), process.cwd())
  const pattern =
    editor && packagePath && !packagePath.startsWith('..')
      ? `./${packagePath.split(sep).join('/')}`
      : './...'
  const issues = scan(sourceRoot, pattern)
  const fresh = audit ? issues : classifyIssues(issues, readBaseline(sourceRoot))
  for (const issue of fresh) {
    const filename = join(root, 'apps/server', issue.Pos.Filename)
    console.log(
      `${filename}:${issue.Pos.Line}:${issue.Pos.Column}: ${issue.Text} (${issue.FromLinter})`,
    )
  }
  if (fresh.length) {
    if (editor) return
    throw new Error(
      `${fresh.length} Go readability issue(s); fix them without expanding the baseline`,
    )
  }
  if (prune) {
    writeBaseline(sourceRoot, issues)
  }
  if (!editor)
    console.log(`Go readability passed; ${issues.length} recorded historical issues remain.`)
}

function staged() {
  const snapshot = mkdtempSync(join(tmpdir(), 'opengencanvas-go-staged-'))
  try {
    const paths = requireSuccess(
      command('git', ['ls-files', '-z', '--', 'apps/server', configName, baselineName]),
      'Listing staged Go files failed',
    )
    requireSuccess(
      command('git', ['checkout-index', '-z', '--stdin', `--prefix=${snapshot}${sep}`], {
        input: paths,
      }),
      'Creating the staged Go snapshot failed',
    )
    format(snapshot)
    lint(snapshot)
  } finally {
    rmSync(snapshot, { recursive: true, force: true })
  }
}

function setup() {
  ensureTool()
  const configured = command('git', ['config', '--local', '--get', 'core.hooksPath'])
  const existing = configured.stdout.trim()
  const originalHook = requireSuccess(
    command('git', ['rev-parse', '--git-path', 'hooks/pre-commit']),
    'Finding Git hooks failed',
  ).trim()
  if (
    (existing && existing !== '.githooks') ||
    (!existing && existsSync(resolve(root, originalHook)))
  ) {
    throw new Error(
      'Existing Git hooks were preserved; add node scripts/go-quality.mjs staged to your pre-commit hook',
    )
  }
  requireSuccess(
    command('git', ['config', '--local', 'core.hooksPath', '.githooks']),
    'Installing Git hooks failed',
  )
  console.log(`golangci-lint v${toolVersion} ready; Go pre-commit checks enabled.`)
}

export function main(mode) {
  switch (mode) {
    case 'format':
      return format(root, true)
    case 'format-check':
      return format(root)
    case 'lint':
      return lint(root)
    case 'audit':
      return lint(root, { audit: true })
    case 'prune':
      return lint(root, { prune: true })
    case 'run':
      return lint(root, { editor: true })
    case 'staged':
      return staged()
    case 'setup':
      return setup()
    case 'check':
      format(root)
      return lint(root)
    default:
      throw new Error('Expected format, format-check, lint, audit, prune, staged, setup or check')
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    main(process.argv[2])
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error))
    process.exitCode = 1
  }
}
