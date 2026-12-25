import { FloatType } from 'three'
import { LUTCubeLoader } from 'three/addons/loaders/LUTCubeLoader.js'
import { cubeSize } from './color-grade'

// Three 的解析器按头部尺寸直接分配纹理，先约束尺寸、行数和域，再统一采样到工程网格。
export function importGradeLut(name: string, text: string) {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.split('#')[0].trim().replace(/\s+/g, ' '))
    .filter(Boolean)
  const sizes = lines.filter((line) => /^LUT_3D_SIZE /i.test(line))
  const size = Number(sizes[0]?.split(' ')[1])
  const invalid = () => new Error('Invalid 3D LUT')
  if (sizes.length !== 1 || !Number.isInteger(size) || size < 2 || size > 65) throw invalid()
  let min = [0, 0, 0],
    max = [1, 1, 1]
  const rows: string[] = []
  for (const line of lines) {
    const parts = line.split(' ')
    const key = parts[0].toUpperCase()
    if (key === 'TITLE' || key === 'LUT_3D_SIZE') continue
    const domain = key === 'DOMAIN_MIN' || key === 'DOMAIN_MAX'
    const values = (domain ? parts.slice(1) : parts).map(Number)
    if (values.length !== 3 || !values.every(Number.isFinite)) throw invalid()
    if (key === 'DOMAIN_MIN') min = values
    else if (key === 'DOMAIN_MAX') max = values
    else rows.push(values.join(' '))
  }
  if (rows.length !== size ** 3 || min.some((v, k) => v >= max[k])) throw invalid()
  const { texture3D } = new LUTCubeLoader()
    .setType(FloatType)
    .parse(`LUT_3D_SIZE ${size}\n${rows.join('\n')}`)
  const rgba = texture3D.image.data as Float32Array
  const clamp = (v: number) => Math.min(1, Math.max(0, v))
  const result = new Uint16Array(cubeSize ** 3 * 3)
  const stride = size * 4,
    plane = size * stride
  for (let i = 0; i < result.length; i += 3) {
    const n = i / 3
    const [r, g, b] = [
      n % cubeSize,
      Math.floor(n / cubeSize) % cubeSize,
      Math.floor(n / cubeSize ** 2),
    ].map((v, k) => clamp((v / (cubeSize - 1) - min[k]) / (max[k] - min[k])) * (size - 1))
    const x = Math.min(size - 2, Math.floor(r)),
      y = Math.min(size - 2, Math.floor(g)),
      z = Math.min(size - 2, Math.floor(b))
    const u = r - x,
      v = g - y,
      w = b - z
    for (let k = 0; k < 3; k++) {
      const p = 4 * x + stride * y + plane * z + k
      const row = (q: number) => rgba[q] * (1 - u) + rgba[q + 4] * u
      const face = (q: number) => row(q) * (1 - v) + row(q + stride) * v
      result[i + k] = Math.round(clamp(face(p) * (1 - w) + face(p + plane) * w) * 65535)
    }
  }
  texture3D.dispose()
  let bytes = ''
  const raw = new Uint8Array(result.buffer)
  for (let i = 0; i < raw.length; i += 8192)
    bytes += String.fromCharCode(...raw.subarray(i, i + 8192))
  return { name, data: btoa(bytes), intensity: 100 }
}
