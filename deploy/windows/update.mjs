import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import {
  appendFileSync,
  existsSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('./', import.meta.url))
const project = join(root, 'OpenGenCanvas')
const envFile = join(project, '.env')
const stack = 'ogc-windows'
const origin = 'https://github.com/Hello-job/OpenGenCanvas.git'
const ref = 'refs/heads/main'
const logFile = join(root, 'auto-deploy.log')
const pending = join(root, '.deploy-pending')
const failedBuild = join(root, '.failed-build')
const lock = join(root, '.deploy-lock')
const taskName =
  'OpenGenCanvas-main-' + createHash('sha256').update(root.toLowerCase()).digest('hex').slice(0, 8)
const mode = process.argv[2]
const scheduled = mode === 'tick'

function check(condition, message) {
  if (!condition) throw new Error(message)
}

function log(message) {
  console.log(message)
  if (existsSync(logFile) && statSync(logFile).size > 1024 * 1024)
    renameSync(logFile, logFile + '.old')
  appendFileSync(logFile, new Date().toISOString() + '  ' + message + '\n')
}

// Never print the output of compose config. It contains database and application secrets.
function run(command, args, cwd = project, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GCM_INTERACTIVE: 'never' },
    stdio: [
      'ignore',
      capture ? 'pipe' : scheduled ? 'ignore' : 'inherit',
      scheduled ? 'ignore' : 'inherit',
    ],
    timeout: command === 'git' ? 300000 : 7200000,
  })
  check(
    result.status === 0,
    command +
      ' ' +
      (command === 'docker' && args[0] === 'compose' ? args[7] : args[0]) +
      ' 执行失败。' +
      (result.error?.code || '请检查上方输出或双击 6-Update-Now.cmd 查看详情。'),
  )
  return result.stdout?.trim() || ''
}

const git = (...args) => run('git', args, project, true)
const compose = (args, dir = project, capture = false) =>
  run(
    'docker',
    ['compose', '-p', stack, '--env-file', envFile, '-f', 'compose.yaml', ...args],
    dir,
    capture,
  )

function checkInstallation() {
  check(
    existsSync(join(root, '.admin-created')) &&
      existsSync(envFile) &&
      existsSync(join(project, '.git')),
    '请将更新工具放在 1-Install.cmd 旁边并完成首次安装。',
  )
  check(
    git('remote', 'get-url', 'origin') === origin,
    '仓库地址不是安装包设定的 GitHub 仓库，已停止。',
  )
  check(
    readFileSync(envFile, 'utf8')
      .split(/\r?\n/)
      .includes('COMPOSE_PROJECT_NAME=' + stack),
    'Compose 项目名已改变，请先核对数据卷。',
  )
}

function checkCheckout(head) {
  check(
    git('rev-parse', 'HEAD') === head && !git('status', '--porcelain', '--untracked-files=normal'),
    '服务器源码有改动，请先检查 OpenGenCanvas 目录的 git status。',
  )
}

function checkCompose(dir) {
  const config = compose(['config', '--format', 'json'], dir, true)
  let parsed
  try {
    parsed = JSON.parse(config)
  } catch {
    throw new Error('无法解析 Compose 服务配置，请检查 Docker Desktop 版本。')
  }
  const { services, volumes } = parsed
  for (const [service, volume, target] of [
    ['postgres', 'postgres-data', '/var/lib/postgresql/data'],
    ['server', 'media-data', '/data/media'],
  ]) {
    check(
      volumes[volume]?.name === stack + '_' + volume &&
        services[service].volumes?.some(
          (v) => v.type === 'volume' && v.source === volume && v.target === target,
        ),
      '数据库或媒体卷映射发生变化，请按项目升级说明手动核对。',
    )
  }
  const ports = Object.values(services).flatMap((s) => s.ports || [])
  check(
    ports.length === 2 &&
      [
        [80, 3030],
        [81, 3031],
      ].every(([target, published]) =>
        services.gateway.ports.some(
          (p) =>
            p.host_ip === '127.0.0.1' && p.target === target && Number(p.published) === published,
        ),
      ),
    '网关端口或服务暴露范围有变化，已停止。',
  )
}

function build(head, target) {
  check(
    !git('ls-tree', '--name-only', target, '--', '.env'),
    '目标提交包含受版本控制的 .env，已停止。',
  )
  const stage = join(root, '.build-' + process.pid)
  git('worktree', 'add', '--detach', stage, target)
  try {
    checkCompose(stage)
    compose(['build'], stage)
  } finally {
    git('worktree', 'remove', stage)
  }
  checkCheckout(head)
}

async function verify() {
  const urls = [
    'http://127.0.0.1:3030/api/v1/system/status',
    'http://127.0.0.1:3030/',
    'http://127.0.0.1:3031/admin/favicon.svg',
  ]
  for (let attempt = 0; attempt < 15; attempt++) {
    try {
      const responses = await Promise.all(
        urls.map((url) => fetch(url, { signal: AbortSignal.timeout(5000), redirect: 'manual' })),
      )
      check(
        responses.every((r) => r.ok) && (await responses[0].json()).status === 'ready',
        '服务尚未就绪。',
      )
      break
    } catch {
      check(attempt < 14, '前台、后台或 API 未通过就绪检查。')
      await delay(2000)
    }
  }
  const running = compose(['ps', '--services', '--status', 'running'], project, true).split(/\r?\n/)
  check(
    ['server', 'postgres', 'gateway', 'realtime', 'web', 'admin'].every((s) => running.includes(s)),
    '部分服务未运行。',
  )
  compose(['exec', '-T', 'server', 'opengencanvas', 'smoke'])
}

async function deploy() {
  if (scheduled && existsSync(pending)) return
  checkInstallation()
  const head = git('rev-parse', 'HEAD')
  const remote = git('ls-remote', '--exit-code', '--refs', 'origin', ref).split(/\s/)[0]
  const retry = existsSync(pending)
  if (head === remote && !retry) {
    if (!scheduled) console.log('已是 main 最新版本 ' + head.slice(0, 12))
    return
  }
  if (
    scheduled &&
    existsSync(failedBuild) &&
    readFileSync(failedBuild, 'utf8') === remote &&
    Date.now() - statSync(failedBuild).mtimeMs < 30 * 60 * 1000
  )
    return
  checkCheckout(head)
  git('fetch', '--no-tags', 'origin', ref)
  const target = git('rev-parse', 'FETCH_HEAD')
  git('merge-base', '--is-ancestor', head, target)
  const release = head.slice(0, 12) + ' → ' + target.slice(0, 12)
  log('正在构建 ' + release)
  run(
    'docker',
    ['volume', 'inspect', stack + '_postgres-data', stack + '_media-data'],
    project,
    true,
  )
  try {
    build(head, target)
  } catch (error) {
    writeFileSync(failedBuild, target)
    throw error
  }
  if (existsSync(failedBuild)) unlinkSync(failedBuild)
  const changes = git(
    'diff',
    '--name-only',
    head,
    target,
    '--',
    'deploy/Caddyfile',
    'deploy/realtime/config.json',
    'relay-plugins',
  )
  const reload = []
  if (retry || changes.includes('deploy/Caddyfile')) reload.push('gateway')
  if (retry || changes.includes('deploy/realtime/config.json')) reload.push('realtime')
  if (retry || changes.includes('relay-plugins/')) reload.push('server')

  // A migration can commit before other services are ready. Never roll it back automatically.
  writeFileSync(pending, release + '\n')
  log('切换版本 ' + release)
  git('checkout', '--no-overwrite-ignore', '--detach', target)
  compose(['up', '-d', '--no-build', '--wait', '--wait-timeout', '240'])
  if (reload.length) {
    compose([
      'up',
      '-d',
      '--no-build',
      '--no-deps',
      '--force-recreate',
      '--wait',
      '--wait-timeout',
      '240',
      ...reload,
    ])
  }
  await verify()
  unlinkSync(pending)
  log('部署成功，网站、API 和队列已通过检查 ' + target.slice(0, 12))
}

async function main() {
  if (mode === 'disable') {
    run('schtasks.exe', ['/Delete', '/TN', taskName, '/F'], root)
    log('已关闭后续自动部署，运行中的部署会继续完成。')
    return
  }
  if (mode === 'enable') {
    checkInstallation()
    check(!existsSync(pending), '上一次部署尚未完成，请先检查日志并运行 6-Update-Now.cmd。')
    git('ls-remote', '--exit-code', '--refs', 'origin', ref)
    const command = '"' + process.execPath + '" "' + fileURLToPath(import.meta.url) + '" tick'
    check(command.length < 262, '请将工具放在较短的路径下。')
    run(
      'schtasks.exe',
      [
        '/Create',
        '/TN',
        taskName,
        '/SC',
        'MINUTE',
        '/MO',
        '2',
        '/TR',
        command,
        '/IT',
        '/RL',
        'LIMITED',
        '/F',
      ],
      root,
    )
    log(
      '已启用 ' +
        taskName +
        '，每两分钟检查 GitHub main。请保持该 Windows 用户登录并运行 Docker Desktop。',
    )
    return
  }
  check(scheduled || mode === 'now', '请选择 enable、disable 或 now。')
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' })
  } catch (error) {
    if (error.code !== 'EEXIST') throw error
    if (!scheduled) console.log('检测到部署锁，请查看 auto-deploy.log 和 .deploy-lock。')
    return
  }
  try {
    await deploy()
  } finally {
    unlinkSync(lock)
  }
}

main().catch((error) => {
  log(
    '失败 ' + error.message + (existsSync(pending) ? ' 自动部署暂停，检查日志后请手动重试。' : ''),
  )
  process.exitCode = 1
})
