import { createInterface } from 'node:readline'
// Disable telemetry before the dynamic import; the library reads this at import time.
process.env.MEM0_TELEMETRY = 'false'
const { executeMemory } = await import('./memory.ts')
const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
let sequence = 0
let started = false
const pending = new Map<
  number,
  { resolve: (value: unknown) => void; reject: (error: Error) => void }
>()
const send = (value: unknown) => process.stdout.write(`${JSON.stringify(value)}\n`)
// Upstream may print diagnostics; keep stdout exclusively for the private RPC protocol.
console.log = console.info = console.warn = console.debug = console.error = () => undefined
input.on('line', (line) => {
  try {
    const message = JSON.parse(line)
    if (!started && message.type === 'start') {
      started = true
      void executeMemory(
        message,
        (request) =>
          new Promise((resolve, reject) => {
            const id = ++sequence
            pending.set(id, { resolve, reject })
            send({ ...request, id })
          }),
      ).then(
        (result) => {
          send({ type: 'done', result })
          process.exit(0)
        },
        () => {
          send({ type: 'failed' })
          process.exit(1)
        },
      )
    } else if (pending.has(message.id)) {
      const callback = pending.get(message.id)!
      pending.delete(message.id)
      if (message.error) callback.reject(new Error('memory_provider_failed'))
      else callback.resolve(message.result)
    } else process.exit(1)
  } catch {
    process.exit(1)
  }
})
input.on('close', () => process.exit(1))
