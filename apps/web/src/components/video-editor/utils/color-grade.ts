import { srgbCube } from './srgb-grade'
import { hueBands, type ClipColorAdjustment } from '../types'

const centers = [0, 30, 60, 120, 180, 240, 270, 315, 360]
const clamp = (n: number) => Math.max(0, Math.min(1, n))
export const cubeSize = 33
export function hasGrade(c?: ClipColorAdjustment) {
  return Boolean(
    c &&
    ((c.formulaVersion === 1 && (c.exposure || c.contrast || c.saturation)) ||
      c.lut ||
      c.highlights ||
      c.shadows ||
      c.temperature ||
      c.tint ||
      c.hsl),
  )
}
export function needsPixels(c?: ClipColorAdjustment) {
  return hasGrade(c) || Boolean(c?.grain || c?.vignette || c?.sharpen)
}

// 预览和编码共用 RGB 查找表，相邻色区按色相线性过渡。
export function gradeCube(c: ClipColorAdjustment) {
  if (c.formulaVersion === 1 || c.lut) return srgbCube(c, cubeSize)
  const data = new Float32Array(cubeSize ** 3 * 3)
  const warmth = (c.temperature ?? 0) / 500,
    tint = (c.tint ?? 0) / 600
  const bands = hueBands.map((k) => c.hsl?.[k] ?? { hue: 0, saturation: 0, lightness: 0 })
  bands.push(bands[0])
  for (let i = 0; i < data.length; i += 3) {
    const n = i / 3
    let r = (n % cubeSize) / (cubeSize - 1),
      g = (Math.floor(n / cubeSize) % cubeSize) / (cubeSize - 1),
      b = Math.floor(n / cubeSize ** 2) / (cubeSize - 1)
    const y = 0.213 * r + 0.715 * g + 0.072 * b
    const lift = ((c.highlights ?? 0) * y * y + (c.shadows ?? 0) * (1 - y) ** 2) / 300
    r = clamp(r + lift + warmth + tint)
    g = clamp(g + lift - tint)
    b = clamp(b + lift - warmth + tint)
    const high = Math.max(r, g, b),
      low = Math.min(r, g, b),
      d = high - low
    if (d > 0 && c.hsl) {
      let h = (r - g) / d + 4
      if (high === r) h = (g - b) / d
      else if (high === g) h = (b - r) / d + 2
      h = (h * 60 + 360) % 360
      const k = centers.findIndex((v) => v > h) - 1
      const f = (h - centers[k]) / (centers[k + 1] - centers[k])
      const mix = (key: 'hue' | 'saturation' | 'lightness') =>
        bands[k][key] * (1 - f) + bands[k + 1][key] * f
      const l = (high + low) / 2
      const s = clamp((d / (1 - Math.abs(2 * l - 1))) * (1 + mix('saturation') / 100))
      const light = clamp(l + (mix('lightness') * Math.min(1, d * 4)) / 200)
      const hue = (h + mix('hue') * 0.6 + 360) % 360
      const channel = (offset: number) => {
        const x = (offset + hue / 30) % 12
        return light - s * Math.min(light, 1 - light) * Math.max(-1, Math.min(x - 3, 9 - x, 1))
      }
      r = channel(0)
      g = channel(8)
      b = channel(4)
    }
    data[i] = r
    data[i + 1] = g
    data[i + 2] = b
  }
  return data
}
export function cubeFile(c: ClipColorAdjustment) {
  const data = gradeCube(c)
  const lines = ['LUT_3D_SIZE ' + cubeSize]
  for (let i = 0; i < data.length; i += 3)
    lines.push(data[i] + ' ' + data[i + 1] + ' ' + data[i + 2])
  return lines.join('\n') + '\n'
}

export function gradePixels(
  frame: ImageData,
  c: ClipColorAdjustment,
  cube: Float32Array | undefined,
  bounds: { x: number; y: number; width: number; height: number },
) {
  const { data, width, height } = frame
  const stride = cubeSize * 3,
    plane = stride * cubeSize
  const strength = (c.sharpen ?? 0) / 400
  for (let i = 0; i < data.length; i += 4) {
    if (!data[i + 3]) continue
    if (cube) {
      const r = (data[i] * (cubeSize - 1)) / 255,
        g = (data[i + 1] * (cubeSize - 1)) / 255,
        b = (data[i + 2] * (cubeSize - 1)) / 255
      const x = Math.min(cubeSize - 2, Math.floor(r)),
        y = Math.min(cubeSize - 2, Math.floor(g)),
        z = Math.min(cubeSize - 2, Math.floor(b))
      const u = r - x,
        v = g - y,
        w = b - z
      for (let j = 0; j < 3; j++) {
        const p = x * 3 + y * stride + z * plane + j
        const low =
          (cube[p] * (1 - u) + cube[p + 3] * u) * (1 - v) +
          (cube[p + stride] * (1 - u) + cube[p + stride + 3] * u) * v
        const high =
          (cube[p + plane] * (1 - u) + cube[p + plane + 3] * u) * (1 - v) +
          (cube[p + plane + stride] * (1 - u) + cube[p + plane + stride + 3] * u) * v
        data[i + j] = 255 * (low * (1 - w) + high * w)
      }
    }
    if (c.vignette || c.grain) {
      const x = (((i / 4) % width) - bounds.x) / bounds.width - 0.5,
        y = (Math.floor(i / 4 / width) - bounds.y) / bounds.height - 0.5
      const shade = 1 - ((c.vignette ?? 0) * (x * x + y * y)) / 50
      const hash = Math.imul(i + 1, 1597334677)
      const grain =
        ((Math.imul(hash ^ (hash >>> 16), 2246822519) >>> 0) / 4294967296 - 0.5) * (c.grain ?? 0)
      for (let j = 0; j < 3; j++) data[i + j] = data[i + j] * shade + grain
    }
  }
  if (!strength) return
  const original = data.slice(),
    row = width * 4
  for (let y = 1; y < height - 1; y++)
    for (let x = 1; x < width - 1; x++) {
      const i = y * row + x * 4
      for (let j = i; j < i + 3; j++)
        data[j] +=
          strength *
          (4 * original[j] -
            original[j - 4] -
            original[j + 4] -
            original[j - row] -
            original[j + row])
    }
}
