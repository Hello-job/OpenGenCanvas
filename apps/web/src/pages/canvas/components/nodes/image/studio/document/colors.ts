const hexToRgb = (hex: string) => {
  const safe = hex.replace('#', '')
  const value =
    safe.length === 3
      ? safe
          .split('')
          .map((c) => c + c)
          .join('')
      : safe
  const num = parseInt(value, 16)
  if (Number.isNaN(num)) return { r: 0, g: 0, b: 0 }
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  }
}

export const parseColorToRgb = (color: string) => {
  if (color.startsWith('rgb')) {
    const parts = color
      .replace(/rgba?\(/, '')
      .replace(')', '')
      .split(',')
      .map((v) => Number(v.trim()))
      .filter((v) => Number.isFinite(v))
    return {
      r: Math.max(0, Math.min(255, Math.round(parts[0] ?? 0))),
      g: Math.max(0, Math.min(255, Math.round(parts[1] ?? 0))),
      b: Math.max(0, Math.min(255, Math.round(parts[2] ?? 0))),
    }
  }
  if (color.startsWith('#')) return hexToRgb(color)
  return { r: 0, g: 0, b: 0 }
}

export const parseColorToRgba = (color: string) => {
  if (color === 'transparent') return { r: 0, g: 0, b: 0, a: 0 }
  if (color.startsWith('rgba')) {
    const parts = color
      .replace('rgba(', '')
      .replace(')', '')
      .split(',')
      .map((item) => item.trim())
    const [r, g, b, a] = parts
    return {
      r: Number(r) || 0,
      g: Number(g) || 0,
      b: Number(b) || 0,
      a: a !== undefined ? Math.min(1, Math.max(0, Number(a))) : 1,
    }
  }
  if (color.startsWith('rgb')) {
    const rgb = parseColorToRgb(color)
    return { ...rgb, a: 1 }
  }
  const rgb = hexToRgb(color)
  return { ...rgb, a: 1 }
}

export const rgbToHsv = (rgb: { r: number; g: number; b: number }) => {
  const r = rgb.r / 255
  const g = rgb.g / 255
  const b = rgb.b / 255
  const max = Math.max(r, g, b)
  const min = Math.min(r, g, b)
  const delta = max - min
  let h = 0
  if (delta !== 0) {
    if (max === r) h = ((g - b) / delta) % 6
    if (max === g) h = (b - r) / delta + 2
    if (max === b) h = (r - g) / delta + 4
    h = Math.round(h * 60)
    if (h < 0) h += 360
  }
  const s = max === 0 ? 0 : delta / max
  const v = max
  return { h, s: Math.round(s * 100), v: Math.round(v * 100) }
}

export const hsvToRgb = (h: number, s: number, v: number) => {
  const hh = ((h % 360) + 360) % 360
  const ss = Math.min(100, Math.max(0, s)) / 100
  const vv = Math.min(100, Math.max(0, v)) / 100
  const c = vv * ss
  const x = c * (1 - Math.abs(((hh / 60) % 2) - 1))
  const m = vv - c
  let r = 0
  let g = 0
  let b = 0
  if (hh < 60) {
    r = c
    g = x
  } else if (hh < 120) {
    r = x
    g = c
  } else if (hh < 180) {
    g = c
    b = x
  } else if (hh < 240) {
    g = x
    b = c
  } else if (hh < 300) {
    r = x
    b = c
  } else {
    r = c
    b = x
  }
  return {
    r: Math.round((r + m) * 255),
    g: Math.round((g + m) * 255),
    b: Math.round((b + m) * 255),
  }
}
