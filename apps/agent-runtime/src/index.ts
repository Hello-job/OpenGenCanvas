import { createInterface } from 'node:readline'
import { execute, type Start } from './runtime.ts'

const input = createInterface({ input: process.stdin, crlfDelay: Infinity })
let sequence = 0
let started = false
const pending = new Map<number, (value: unknown) => void>()
const streams = new Map<number, { controller?: ReadableStreamDefaultController<Uint8Array> }>()
const encoder = new TextEncoder()
function send(value: unknown): void {
  process.stdout.write(`${JSON.stringify(value)}\n`)
}
input.on('line', (line) => {
  try {
    const message = JSON.parse(line)
    if (!started && message.type === 'start') {
      started = true
      void execute(message as Start, (request) => {
        const id = ++sequence
        return new Promise((resolve) => {
          pending.set(id, resolve)
          send({ ...request, id })
        })
      }).then(
        () => {
          send({ type: 'done' })
          input.close()
        },
        () => {
          // No private provider errors on stdout/stderr.
          send({ type: 'failed' })
          input.close()
          process.exitCode = 1
        },
      )
    } else if (typeof message.id === 'number' && message.stream) {
      if (message.stream === 'chunk' && typeof message.chunk === 'string') {
        if (!streams.has(message.id)) {
          const resolve = pending.get(message.id)
          if (!resolve) throw new Error('unknown_stream')
          const state: { controller?: ReadableStreamDefaultController<Uint8Array> } = {}
          streams.set(message.id, state)
          const body = new ReadableStream<Uint8Array>({
            start(controller) {
              state.controller = controller
            },
            cancel() {
              state.controller = undefined
            },
          })
          pending.delete(message.id)
          resolve(new Response(body, { headers: { 'content-type': 'text/event-stream' } }))
        }
        streams.get(message.id)!.controller?.enqueue(encoder.encode(message.chunk))
      } else if (message.stream === 'end' && streams.has(message.id)) {
        streams.get(message.id)!.controller?.close()
        streams.delete(message.id)
      } else throw new Error('invalid_stream')
    } else if (typeof message.id === 'number' && pending.has(message.id)) {
      pending.get(message.id)!(message.result)
      pending.delete(message.id)
    } else {
      process.exit(1)
    }
  } catch {
    process.exit(1)
  }
})
input.on('close', () => {
  if (pending.size > 0 || streams.size > 0) process.exit(1)
})
