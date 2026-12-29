// Exercise the updater entry point with real local Git operations. Do not contact GitHub,
// register system tasks or start/stop containers during a tooling test.
import child from 'node:child_process'
import { appendFileSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { join } from 'node:path'

const original = child.spawnSync
const ok = (stdout = '') => ({ status: 0, stdout })
const root = process.cwd()

child.spawnSync = (cmd, args, opts) => {
  if (cmd === 'git') {
    if (args[0] === 'remote' && args[1] === 'get-url')
      return ok('https://github.com/Hello-job/OpenGenCanvas.git')
    return original(cmd, args, opts)
  }
  appendFileSync(join(root, 'calls'), JSON.stringify({ cmd, args, cwd: opts.cwd }) + '\n')
  if (cmd === 'schtasks.exe' || (cmd === 'docker' && args[0] === 'volume')) return ok()
  if (cmd !== 'docker' || args[0] !== 'compose') throw new Error('Unexpected command')
  const action = args[7]
  if (action === 'config') {
    if (process.env.OGC_TEST_COMPOSE === '1') return original(cmd, args, opts)
    const volume = (source, target) => ({ volumes: [{ type: 'volume', source, target }] })
    return ok(
      JSON.stringify({
        volumes: {
          'media-data': { name: 'ogc-windows_media-data' },
          'postgres-data': { name: 'ogc-windows_postgres-data' },
        },
        services: {
          server: volume('media-data', '/data/media'),
          postgres: volume('postgres-data', '/var/lib/postgresql/data'),
          gateway: {
            ports: [80, 81].map((target) => ({
              target,
              host_ip: '127.0.0.1',
              published: target + 2950,
            })),
          },
        },
      }),
    )
  }
  if (process.env.OGC_TEST_FAIL === action) return { status: 1 }
  if (action === 'ps') return ok('server\npostgres\ngateway\nrealtime\nweb\nadmin')
  if (['build', 'up', 'exec'].includes(action)) return ok()
  throw new Error('Unexpected Compose operation')
}
syncBuiltinESMExports()
globalThis.fetch = async (url) => {
  appendFileSync(join(root, 'calls'), JSON.stringify({ cmd: 'probe', url }) + '\n')
  return Response.json({ status: 'ready' })
}
