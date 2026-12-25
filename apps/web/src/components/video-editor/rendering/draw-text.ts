import { animateText } from '../utils/text-animation'
import { subtitleWords } from '../utils/subtitles'
import type { TextClip } from '../types'

const graphemes = new Intl.Segmenter(undefined, { granularity: 'grapheme' })

function textLayout(ctx: CanvasRenderingContext2D, clip: TextClip, width: number, height: number) {
  const scale = (height / 1080) * ((clip.textScale ?? 100) / 100)
  const font = clip.fontSize * scale
  ctx.font = `${clip.italic ? 'italic ' : ''}${clip.fontWeight ?? (clip.bold === false ? 400 : 600)} ${font}px ${clip.fontFamily ?? 'sans-serif'}`
  ctx.letterSpacing = `${(clip.letterSpacing ?? 0) * scale}px`
  const max = (width * (clip.maxWidth ?? 95) * (clip.textScale ?? 100)) / 10000
  const lines: string[] = []
  for (const paragraph of clip.text.split('\n')) {
    if (ctx.measureText(paragraph).width <= max) {
      lines.push(paragraph)
      continue
    }
    let line = ''
    // 保留单词边界；长单词和无空格文本在字素边界换行。
    for (const token of paragraph.split(/(\s+)/u)) {
      if (line && ctx.measureText(line + token).width > max) {
        lines.push(line.trimEnd())
        line = ''
      }
      if (!line && !token.trim()) continue
      if (ctx.measureText(token).width <= max) {
        line += token
        continue
      }
      for (const { segment } of graphemes.segment(token)) {
        if (line && ctx.measureText(line + segment).width > max) {
          lines.push(line)
          line = ''
        }
        line += segment
      }
    }
    lines.push(line.trimEnd())
  }
  const lineHeight = (font * (clip.lineHeight ?? 125)) / 100
  const w = Math.min(max, Math.max(font, ...lines.map((line) => ctx.measureText(line).width)))
  const h = lineHeight * lines.length
  let x = clip.x * width - w / 2
  if (clip.align === 'left') x = clip.x * width
  if (clip.align === 'right') x = clip.x * width - w
  return {
    lines,
    scale,
    max,
    lineHeight,
    bounds: { x, y: clip.y * height - h / 2, width: w, height: h },
  }
}

export function drawEditText(
  ctx: CanvasRenderingContext2D,
  clip: TextClip,
  width: number,
  height: number,
  time = clip.start,
) {
  ctx.save()
  const { lines, scale, max, lineHeight, bounds } = textLayout(ctx, clip, width, height)
  animateText(ctx, clip, time, bounds, height)
  ctx.textAlign = clip.align ?? 'center'
  ctx.textBaseline = 'middle'
  if (clip.backgroundOpacity) {
    ctx.save()
    ctx.fillStyle = clip.backgroundColor ?? '#000000'
    ctx.globalAlpha *= clip.backgroundOpacity / 100
    if (clip.backgroundBlur) ctx.filter = `blur(${clip.backgroundBlur * scale}px)`
    if (clip.backgroundRadius) {
      ctx.beginPath()
      ctx.roundRect(bounds.x, bounds.y, bounds.width, bounds.height, clip.backgroundRadius * scale)
      ctx.fill()
    } else ctx.fillRect(bounds.x, bounds.y, bounds.width, bounds.height)
    ctx.restore()
  }
  ctx.fillStyle = clip.color
  let stroke = (clip.strokeWidth ?? 0) * scale
  if (clip.strokeWidth === undefined && clip.textType === 'subtitle')
    stroke = Math.max(1, (clip.fontSize * scale) / 12)
  if (stroke > 0) {
    ctx.strokeStyle = clip.strokeColor ?? '#000000'
    ctx.lineWidth = stroke
    ctx.lineJoin = 'round'
  }
  const words = subtitleWords(clip)
  const position = (time - clip.start) / clip.duration
  const word =
    words[Math.min(words.length - 1, Math.max(0, Math.floor(position * words.length + 1e-8)))]
  let offset = 0
  const loop = clip.animation?.loop
  const wave = loop?.kind === 'wave'
  lines.forEach((line, index) => {
    const x = clip.x * width
    const y = bounds.y + (index + 0.5) * lineHeight
    const natural = ctx.measureText(line).width
    const fit = Math.min(1, max / natural)
    let left = x
    if (clip.align === 'right') left -= natural * fit
    else if (clip.align !== 'left') left -= (natural * fit) / 2
    const begin = clip.text.indexOf(line, offset)
    offset = begin + line.length
    const paint = (text: string, px: number, py: number, start: number) => {
      const from = word ? Math.max(start, word.index) : 0
      const to = word ? Math.min(start + text.length, word.index + word.segment.length) : 0
      const highlighted = to > from
      const x1 = highlighted ? left + ctx.measureText(line.slice(0, from - begin)).width * fit : 0
      const x2 = highlighted ? left + ctx.measureText(line.slice(0, to - begin)).width * fit : 0
      ctx.save()
      if (highlighted) {
        // 挖掉高亮词区域，透明高亮才能透出真实画面，避免下层普通字色穿透。
        ctx.beginPath()
        ctx.rect(
          left - height,
          py - height - lineHeight,
          natural + 2 * height,
          2 * (height + lineHeight),
        )
        ctx.rect(x1, py - lineHeight / 2, x2 - x1, lineHeight)
        ctx.clip('evenodd')
      }
      if (stroke > 0) {
        ctx.save()
        ctx.globalAlpha *= (clip.strokeOpacity ?? 100) / 100
        ctx.strokeText(text, px, py, max)
        ctx.restore()
      }
      ctx.globalAlpha *= (clip.textOpacity ?? 100) / 100
      ctx.fillText(text, px, py, max)
      ctx.restore()
      if (!highlighted) return
      ctx.save()
      ctx.beginPath()
      ctx.rect(x1, py - lineHeight / 2, x2 - x1, lineHeight)
      ctx.clip()
      ctx.save()
      ctx.globalAlpha *= (clip.highlightBackgroundOpacity ?? 100) / 100
      ctx.fillStyle = clip.highlightBackground ?? '#000000'
      ctx.fillRect(x1, py - lineHeight / 2, x2 - x1, lineHeight)
      ctx.restore()
      ctx.globalAlpha *= (clip.highlightOpacity ?? 100) / 100
      ctx.fillStyle = clip.highlightColor ?? '#ffffff'
      ctx.fillText(text, px, py, max)
      ctx.restore()
    }
    if (!wave) {
      paint(line, x, y, begin)
      return
    }
    ctx.textAlign = 'left'
    let glyph = 0
    for (const part of graphemes.segment(line)) {
      const dx = ctx.measureText(line.slice(0, part.index)).width * fit
      const dy =
        Math.sin(((time - clip.start) / loop.duration) * Math.PI * 2 - glyph * 0.65) *
        lineHeight *
        0.16
      paint(part.segment, left + dx, y + dy, begin + part.index)
      glyph++
    }
  })
  ctx.restore()
}
export async function textOverlay(
  clip: TextClip | TextClip[],
  width: number,
  height: number,
  time?: number,
) {
  await document.fonts.ready
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')
  if (!ctx) throw new Error('Canvas unavailable')
  for (const item of Array.isArray(clip) ? clip : [clip])
    drawEditText(ctx, item, width, height, time)
  const blob = await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Text rendering failed'))),
      'image/png',
    ),
  )
  return new Uint8Array(await blob.arrayBuffer())
}

// 选框、浮栏和行内输入共用测量画布，避免每次键入重复创建画布。
let measurement: HTMLCanvasElement | undefined
export function editTextBounds(clip: TextClip, width: number, height: number) {
  measurement ??= document.createElement('canvas')
  const ctx = measurement.getContext('2d')
  if (!ctx) return { x: clip.x * width, y: clip.y * height, width: 1, height: 1 }
  return textLayout(ctx, clip, width, height).bounds
}
