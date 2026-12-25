import { hueBands, type ClipColorAdjustment } from '../types'

const clamp = (x: number) => Math.max(0, Math.min(1, x))
const linear = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)
const srgb = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055)
const luma = (r: number, g: number, b: number) => 0.2126 * r + 0.7152 * g + 0.0722 * b
const smooth = (x: number) => {
  const t = clamp(x)
  return t * t * (3 - 2 * t)
}
const centers = [0, 30, 60, 120, 180, 240, 270, 300, 360]
const mix = (a: number, b: number, t: number) => a + (b - a) * t

// 在 HSV 色轮相邻两档之间插值，接近灰色时平滑减弱，避免灰部染色。
function selective(
  r: number,
  g: number,
  b: number,
  adjustments: NonNullable<ClipColorAdjustment['hsl']>,
) {
  const peak = Math.max(r, g, b),
    chroma = peak - Math.min(r, g, b)
  const sat = peak ? chroma / peak : 0
  if (sat <= 0.02) return [r, g, b]
  let hue = 4 + (r - g) / chroma
  if (peak === g) hue = 2 + (b - r) / chroma
  if (peak === r) hue = (g - b) / chroma
  hue = (hue * 60 + 360) % 360
  const i = centers.findIndex((x) => x > hue) - 1
  const t = (hue - centers[i]) / (centers[i + 1] - centers[i])
  const a = adjustments[hueBands[i]],
    b1 = adjustments[hueBands[(i + 1) % 8]]
  const weight = smooth((sat - 0.02) / 0.18) / 100
  const shift = (k: 'hue' | 'saturation' | 'lightness') =>
    mix(a?.[k] ?? 0, b1?.[k] ?? 0, t) * weight
  const angle = (hue + 30 * shift('hue') + 360) / 60
  const range = peak * clamp(sat * (1 + shift('saturation')))
  const top = peak + 0.2 * shift('lightness')
  return [5, 3, 1].map((offset) => {
    const x = (angle + offset) % 6
    return clamp(top - range * clamp(Math.min(x, 4 - x)))
  })
}

// 导入的 LUT 先作用于 sRGB。白平衡与曝光在线性光空间处理，明暗和饱和度回到显示空间。
export function srgbCube(c: ClipColorAdjustment, size: number) {
  const data = new Float32Array(size ** 3 * 3)
  let lut: Uint16Array | undefined
  if (c.lut && 'data' in c.lut)
    lut = new Uint16Array(Uint8Array.from(atob(c.lut.data), (ch) => ch.charCodeAt(0)).buffer)
  const look = c.lut && 'palette' in c.lut ? c.lut : undefined
  const stops = look?.palette.map((rgb) => [16, 8, 0].map((shift) => ((rgb >> shift) & 255) / 255))
  const lutMix = (c.lut?.intensity ?? 0) / 100,
    strength = (c.strength ?? 100) / 100
  const warm = (c.temperature ?? 0) * 0.003
  const balance = [1 + warm, 1 - (c.tint ?? 0) * 0.002, 1 - warm] as const
  const gain = 2 ** c.exposure / luma(...balance)
  const contrast = c.contrast * 0.006,
    saturation = 1 + c.saturation / 100
  for (let i = 0; i < data.length; i += 3) {
    const n = i / 3
    const input = [n % size, Math.floor(n / size) % size, Math.floor(n / size ** 2)].map((v, k) => {
      const x = v / (size - 1)
      return lut ? mix(x, lut[i + k] / 65535, lutMix) : x
    })
    // 沿参考色阶映射亮度，再按预设保留原片色差。只在生成查找表时计算。
    if (look && stops && lutMix) {
      const light = luma(input[0], input[1], input[2])
      const pos = light * (stops.length - 1)
      const left = Math.min(Math.floor(pos), stops.length - 2)
      for (let k = 0; k < 3; k++) {
        const tone = mix(stops[left][k], stops[left + 1][k], pos - left)
        const target = clamp(tone + (input[k] - light) * look.chroma)
        input[k] = mix(input[k], target, lutMix)
      }
    }
    const [r, g, b] = input.map((x, k) => srgb(linear(x) * balance[k] * gain))
    const y = luma(r, g, b)
    const tone =
      y +
      (y - 0.5) * contrast +
      (c.highlights ?? 0) * 0.0025 * smooth(2 * y - 1) +
      (c.shadows ?? 0) * 0.0025 * (1 - smooth(2 * y))
    const channel = (x: number) => clamp(tone + (x - y) * saturation)
    const adjusted = [channel(r), channel(g), channel(b)] as const
    const result = c.hsl ? selective(...adjusted, c.hsl) : adjusted
    for (let k = 0; k < 3; k++) data[i + k] = mix(input[k], result[k], strength)
  }
  return data
}
