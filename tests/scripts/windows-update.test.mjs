import assert from 'node:assert/strict'
import { execFileSync, spawnSync } from 'node:child_process'
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'

function installation(t) {
  const root = realpathSync(mkdtempSync(join(tmpdir(), 'ogc deploy ')))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const upstream = join(root, 'upstream')
  const project = join(root, 'OpenGenCanvas')
  mkdirSync(upstream)
  const git = (cwd, ...args) =>
    execFileSync(
      'git',
      [
        '-c',
        'user.name=Test',
        '-c',
        'user.email=test@example.test',
        '-c',
        'commit.gpgsign=false',
        ...args,
      ],
      { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] },
    ).trim()
  const push = (file, contents) => {
    writeFileSync(join(upstream, file), contents)
    git(upstream, 'add', '-f', file)
    git(upstream, 'commit', '-m', 'change ' + file)
    return git(upstream, 'rev-parse', 'HEAD')
  }
  git(upstream, 'init', '-b', 'main')
  copyFileSync(new URL('../../compose.yaml', import.meta.url), join(upstream, 'compose.yaml'))
  git(upstream, 'add', 'compose.yaml')
  const first = push('.gitignore', '.env\n')
  git(root, 'clone', '--depth=1', '--no-local', upstream, project)
  git(project, 'checkout', '--detach', first)
  const env =
    'COMPOSE_PROJECT_NAME=ogc-windows\nPOSTGRES_PASSWORD=private-test-password\nMODEL_ENCRYPTION_KEY=private-test-key\nREALTIME_PROXY_KEY=test\n'
  writeFileSync(join(project, '.env'), env)
  writeFileSync(join(root, '.admin-created'), first)
  copyFileSync(
    new URL('../../deploy/windows/update.mjs', import.meta.url),
    join(root, 'update.mjs'),
  )
  const run = (mode, fail = '', expected = 0) => {
    const result = spawnSync(
      process.execPath,
      [
        '--import',
        new URL('./fixtures/windows-update-host.mjs', import.meta.url).href,
        'update.mjs',
        mode,
      ],
      {
        cwd: root,
        encoding: 'utf8',
        env: { ...process.env, OGC_TEST_FAIL: fail },
      },
    )
    assert.equal(result.status, expected, result.stdout + result.stderr)
    assert.equal(readFileSync(join(project, '.env'), 'utf8'), env)
    assert(!readdirSync(root).some((file) => file.startsWith('.build-')))
    return result.stdout
  }
  const calls = () =>
    existsSync(join(root, 'calls'))
      ? readFileSync(join(root, 'calls'), 'utf8')
          .trim()
          .split('\n')
          .map((line) => JSON.parse(line))
      : []
  return { push, run, root, project, first, head: () => git(project, 'rev-parse', 'HEAD'), calls }
}

test('Windows deploy checks main, builds separately and verifies the updated stack only once', (t) => {
  const { push, run, root, project, head, calls } = installation(t)
  run('enable')
  const task = calls()[0].args
  assert.deepEqual(task.slice(3, 7), ['/SC', 'MINUTE', '/MO', '2'])
  assert.ok(task.includes('/IT'))
  assert.ok(task[8].endsWith('update.mjs" tick'))
  run('tick')
  assert.equal(calls().length, 1)
  push('app', 'one')
  const latest = push('app', 'two')
  run('tick')
  assert.equal(head(), latest)
  const actions = calls().filter((c) => c.args?.[0] === 'compose')
  assert.deepEqual(
    actions.map((c) => c.args[7]),
    ['config', 'build', 'up', 'ps', 'exec'],
  )
  assert.notEqual(actions[1].cwd, project)
  assert.equal(actions[2].cwd, project)
  assert.ok(
    actions.every((c) => c.args[4] === join(project, '.env') && c.args[2] === 'ogc-windows'),
  )
  assert.equal(actions.at(-1).args.at(-1), 'smoke')
  assert.equal(calls().filter((c) => c.cmd === 'probe').length, 3)
  const count = calls().length
  run('tick')
  assert.equal(calls().length, count)
  run('disable')
  assert.equal(calls().at(-1).args[2], task[2])
  assert.doesNotMatch(readFileSync(join(root, 'auto-deploy.log'), 'utf8'), /private-test/)
})

test('Windows deploy preserves a dirty checkout and keeps the live revision on build failure', (t) => {
  const { push, run, root, project, head, first, calls } = installation(t)
  push('app', 'new version')
  writeFileSync(join(project, 'compose.yaml'), 'local change')
  assert.match(run('now', '', 1), /有改动/)
  assert.equal(calls().length, 0)
  copyFileSync(new URL('../../compose.yaml', import.meta.url), join(project, 'compose.yaml'))
  run('tick', 'build', 1)
  assert.equal(head(), first)
  assert(!calls().some((c) => c.args?.includes('up')))
  assert(!existsSync(join(root, '.deploy-pending')))
  const count = calls().length
  run('tick')
  assert.equal(calls().length, count)
  const corrected = push('app', 'corrected version')
  run('tick')
  assert.equal(head(), corrected)
  push('.env', 'do not overwrite')
  assert.match(run('now', '', 1), /受版本控制/)
  assert.equal(head(), corrected)
})

test('Windows deploy rejects a rewritten main before building', (t) => {
  const { push, run, root, first, head, calls } = installation(t)
  execFileSync('git', ['checkout', '--orphan', 'rewritten'], {
    cwd: join(root, 'upstream'),
    stdio: 'ignore',
  })
  push('app', 'unrelated commit')
  execFileSync('git', ['branch', '-f', 'main', 'HEAD'], { cwd: join(root, 'upstream') })
  assert.match(run('now', '', 1), /merge-base/)
  assert.equal(head(), first)
  assert.equal(calls().length, 0)
})

test('Windows deploy pauses after failed verification and allows an explicit retry of the same commit', (t) => {
  const { push, run, root, head, calls } = installation(t)
  const target = push('app', 'test')
  run('tick', 'exec', 1)
  assert.equal(head(), target)
  assert.ok(existsSync(join(root, '.deploy-pending')))
  const count = calls().length
  run('tick')
  assert.equal(calls().length, count)
  assert.match(run('now'), /部署成功/)
  assert(!existsSync(join(root, '.deploy-pending')))
  writeFileSync(join(root, '.deploy-lock'), '1234')
  push('app', 'locked')
  run('tick')
  assert.equal(head(), target)
})
