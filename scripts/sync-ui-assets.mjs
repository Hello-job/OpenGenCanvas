import { cp, mkdir, rm } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

const target = process.argv[2]
if (!['web', 'admin'].includes(target)) throw new Error('Expected web or admin')
const source = fileURLToPath(new URL('../packages/ui/public/', import.meta.url))
const destination = fileURLToPath(new URL(`../apps/${target}/.public/`, import.meta.url))
await rm(destination, { recursive: true, force: true })
await mkdir(destination, { recursive: true })
await cp(fileURLToPath(new URL(`../apps/${target}/public/`, import.meta.url)), destination, {
  recursive: true,
})
await cp(source, destination, { recursive: true })
if (target === 'web') {
  const vision = new URL('../apps/web/node_modules/@mediapipe/tasks-vision/', import.meta.url)
  await mkdir(destination + 'mediapipe/wasm', { recursive: true })
  await cp(new URL('vision_bundle.mjs', vision), destination + 'mediapipe/vision_bundle.mjs')
  for (const name of ['vision_wasm_module_internal.js', 'vision_wasm_module_internal.wasm']) {
    await cp(new URL('wasm/' + name, vision), destination + 'mediapipe/wasm/' + name)
  }
}
