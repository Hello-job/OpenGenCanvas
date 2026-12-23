type GLTFAnimation = { name?: string; channels?: { target?: { node?: number; path?: string } }[] }

// Older scene builds exported root-relative camera tracks without a target node.
// Repair only an explicitly named camera clip with one unambiguous camera.
export function repairLegacyCameraTracks(bytes: ArrayBuffer) {
  const unchanged = { bytes, cameraRotationClips: [] as number[] }
  if (bytes.byteLength < 20) return unchanged
  const header = new DataView(bytes)
  if (header.getUint32(0, true) !== 0x46546c67 || header.getUint32(16, true) !== 0x4e4f534a)
    return unchanged
  const length = header.getUint32(12, true),
    end = 20 + length
  if (end > bytes.byteLength) return unchanged
  const document = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 20, length))) as {
    nodes?: { camera?: number }[]
    animations?: GLTFAnimation[]
  }
  const cameras =
    document.nodes?.flatMap((node, index) => (typeof node.camera === 'number' ? [index] : [])) ?? []
  if (cameras.length !== 1) return unchanged
  let changed = false
  const cameraRotationClips: number[] = []
  for (const [index, clip] of (document.animations ?? []).entries()) {
    if (!/camera|镜头|机位|运镜|orbit|dolly|crane/i.test(clip.name ?? '')) continue
    for (const channel of clip.channels ?? []) {
      const target = channel.target
      if (
        target &&
        target.node === undefined &&
        ['translation', 'rotation'].includes(target.path ?? '')
      ) {
        if (target.path === 'rotation') cameraRotationClips.push(index)
        target.node = cameras[0]
        changed = true
      }
    }
  }
  if (!changed) return unchanged
  const json = new TextEncoder().encode(JSON.stringify(document)),
    padded = Math.ceil(json.byteLength / 4) * 4
  const result = new ArrayBuffer(20 + padded + bytes.byteLength - end),
    view = new DataView(result)
  new Uint8Array(result, 0, 20).set(new Uint8Array(bytes, 0, 20))
  view.setUint32(8, result.byteLength, true)
  view.setUint32(12, padded, true)
  new Uint8Array(result, 20, padded).fill(32)
  new Uint8Array(result, 20, json.byteLength).set(json)
  new Uint8Array(result, 20 + padded).set(new Uint8Array(bytes, end))
  return { bytes: result, cameraRotationClips }
}
