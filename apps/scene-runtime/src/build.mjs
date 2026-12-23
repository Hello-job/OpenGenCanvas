// This program is ONLY a container entry point. The vm timeout is a convenience;
// the network-less, read-only, unprivileged container is the isolation boundary.
import vm from 'node:vm'
import { pathToFileURL } from 'node:url'
import * as THREE from 'three'
import { GLTFExporter } from 'three/addons/exporters/GLTFExporter.js'

class BlobReader {
  readAsArrayBuffer(blob) {
    void blob.arrayBuffer().then((result) => {
      this.result = result
      this.onloadend?.()
    })
  }

  readAsDataURL(blob) {
    void blob.arrayBuffer().then((bytes) => {
      this.result = `data:${blob.type};base64,${Buffer.from(bytes).toString('base64')}`
      this.onloadend?.()
    })
  }
}
globalThis.FileReader = BlobReader

export async function buildScene(source) {
  if (typeof source !== 'string' || !source.trim() || Buffer.byteLength(source) > 60_000)
    throw new Error('scene_source_invalid')
  const context = vm.createContext({ THREE, console: Object.freeze({ log() {}, warn() {} }) })
  const result = new vm.Script(`(function () { 'use strict';\n${source}\n})()`, {
    filename: 'scene.js',
  }).runInContext(context, { timeout: 3000 })
  if (!result?.scene?.isScene || result.then) throw new Error('Return { scene, animations }')
  const { scene, animations = [] } = result
  if (!Array.isArray(animations) || animations.length > 128)
    throw new Error('scene_animation_limit')
  let triangles = 0
  const nodes = [],
    ids = new Set()
  function visit(object, path) {
    if (nodes.length >= 5000) throw new Error('scene_node_limit')
    const id = object.userData.studioId || `node-${path.join('-')}`
    if (typeof id !== 'string' || !/^[A-Za-z0-9_-]{1,100}$/.test(id) || ids.has(id))
      throw new Error('Use unique ASCII userData.studioId values')
    ids.add(id)
    object.userData = { studioId: id }
    object.name ||= id
    for (const n of [...object.position, ...object.quaternion, ...object.scale])
      if (!Number.isFinite(n) || Math.abs(n) > 10000) throw new Error('scene_transform_invalid')
    if (object.isMesh) {
      const position = object.geometry?.getAttribute('position')
      triangles += (object.geometry?.index?.count ?? position?.count ?? 0) / 3
      if (triangles > 300000) throw new Error('scene_triangle_limit')
      for (const material of Array.isArray(object.material) ? object.material : [object.material])
        if (!material || material.isShaderMaterial || material.isRawShaderMaterial)
          throw new Error('Use standard glTF materials')
    }
    nodes.push({
      id,
      name: object.name,
      kind: object.isCamera
        ? 'camera'
        : object.isLight
          ? 'light'
          : object.isMesh
            ? 'mesh'
            : 'group',
    })
    object.children.forEach((child, index) => visit(child, [...path, index]))
  }
  scene.children.forEach((object, index) => visit(object, [index]))
  if (!nodes.length) throw new Error('scene_empty')
  for (const clip of animations) {
    if (!clip?.isAnimationClip && !(clip instanceof THREE.AnimationClip)) {
      if (!clip?.tracks || typeof clip.duration !== 'number')
        throw new Error('scene_animation_invalid')
    }
    if (!Number.isFinite(clip.duration) || clip.duration < 0 || clip.duration > 600)
      throw new Error('scene_duration_invalid')
    for (const track of clip.tracks) {
      const binding = THREE.PropertyBinding.parseTrackName(track.name)
      const target = binding.nodeName && THREE.PropertyBinding.findNode(scene, binding.nodeName)
      if (!target || target === scene)
        throw new Error(
          'Animation tracks must target a scene object name or UUID, e.g. MainCamera.position; root-relative .position/.quaternion tracks cannot be exported',
        )
      if (track.times.length > 18001 || track.values.length > 72004)
        throw new Error('scene_keyframe_limit')
      for (const value of [...track.times, ...track.values])
        if (!Number.isFinite(value)) throw new Error('scene_keyframe_invalid')
    }
  }
  const bytes = await new GLTFExporter().parseAsync(scene, {
    binary: true,
    animations,
    onlyVisible: false,
    trs: true,
  })
  if (!(bytes instanceof ArrayBuffer) || bytes.byteLength > 30 * 1024 * 1024)
    throw new Error('scene_file_limit')
  return {
    glb: Buffer.from(bytes).toString('base64'),
    nodes,
    triangles: Math.ceil(triangles),
    duration: Math.max(0, ...animations.map((clip) => clip.duration)),
    bounds: (() => {
      const box = new THREE.Box3().setFromObject(scene)
      return box.isEmpty() ? null : [...box.min, ...box.max]
    })(),
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  let input = ''
  for await (const chunk of process.stdin) {
    input += chunk
    if (Buffer.byteLength(input) > 65000) process.exit(2)
  }
  try {
    const result = await buildScene(JSON.parse(input).source)
    process.stdout.write(JSON.stringify(result))
  } catch (error) {
    const message = error instanceof Error ? error.message.slice(0, 300) : 'scene_build_failed'
    process.stdout.write(JSON.stringify({ error: message }))
    process.exitCode = 1
  }
}
