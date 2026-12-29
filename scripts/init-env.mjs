import { randomBytes } from 'node:crypto'
import { readFile, appendFile, writeFile } from 'node:fs/promises'

const grafanaPassword = randomBytes(24).toString('hex')
const password = randomBytes(24).toString('hex')
const encryptionKey = randomBytes(32).toString('base64')
const realtimeKey = randomBytes(32).toString('hex')
const newApiSecret = randomBytes(32).toString('hex')
const content = `GRAFANA_ADMIN_PASSWORD=${grafanaPassword}\nPOSTGRES_PASSWORD=${password}\nDATABASE_URL=postgres://opengencanvas:${password}@127.0.0.1:55432/opengencanvas?sslmode=disable\nHTTP_ADDR=127.0.0.1:8088\nLOCAL_DB_PORT=55432\nWEB_PORT=3030\nPUBLIC_URL=http://127.0.0.1:3030\nADMIN_PUBLIC_URL=http://127.0.0.1:3031\nAPI_INTERNAL_URL=http://127.0.0.1:8088\nTRUSTED_PROXIES=127.0.0.1,::1\nMODEL_ENCRYPTION_KEY=${encryptionKey}\nREALTIME_PROXY_KEY=${realtimeKey}\nNEW_API_SESSION_SECRET=${newApiSecret}\n`
try {
  await writeFile(new URL('../.env', import.meta.url), content, { flag: 'wx', mode: 0o600 })
  console.log('Created .env with a random database password.')
} catch (error) {
  if (error.code !== 'EEXIST') throw error
  const path = new URL('../.env', import.meta.url)
  const existing = await readFile(path, 'utf8')
  if (/^NEW_API_SESSION_SECRET=$/m.test(existing)) {
    await writeFile(
      path,
      existing.replace(/^NEW_API_SESSION_SECRET=$/m, 'NEW_API_SESSION_SECRET=' + newApiSecret),
    )
  } else if (!/^NEW_API_SESSION_SECRET=/m.test(existing)) {
    await appendFile(path, `\nNEW_API_SESSION_SECRET=${newApiSecret}\n`)
  }
  if (!/^MODEL_ENCRYPTION_KEY=/m.test(existing)) {
    await appendFile(path, `\nMODEL_ENCRYPTION_KEY=${encryptionKey}\n`)
    console.log('Added model encryption key; existing settings unchanged.')
  } else console.log('.env already exists; existing settings preserved.')
  if (!/^REALTIME_PROXY_KEY=.+/m.test(existing)) {
    const latest = await readFile(path, 'utf8')
    if (/^REALTIME_PROXY_KEY=/m.test(latest))
      await writeFile(
        path,
        latest.replace(/^REALTIME_PROXY_KEY=.*$/m, `REALTIME_PROXY_KEY=${realtimeKey}`),
      )
    else await appendFile(path, `\nREALTIME_PROXY_KEY=${realtimeKey}\n`)
  }
  if (!/^GRAFANA_ADMIN_PASSWORD=.+/m.test(existing)) {
    const latest = await readFile(path, 'utf8')
    if (/^GRAFANA_ADMIN_PASSWORD=$/m.test(latest))
      await writeFile(
        path,
        latest.replace(/^GRAFANA_ADMIN_PASSWORD=$/m, 'GRAFANA_ADMIN_PASSWORD=' + grafanaPassword),
      )
    else await appendFile(path, `\nGRAFANA_ADMIN_PASSWORD=${grafanaPassword}\n`)
  }
}
