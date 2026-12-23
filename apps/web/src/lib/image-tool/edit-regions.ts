export type EditBox = { x: number; y: number; width: number; height: number }
export type RegionTool = 'mark' | 'brush' | 'arrow' | 'text' | 'eraser'
export type Point = { x: number; y: number }
export type EditRegion = EditBox & {
  instruction: string
  kind?: Exclude<RegionTool, 'eraser'>
  points?: Point[]
}
const prefix =
  '按编号修改参考图。坐标单位为原图宽高的百分比。brush 沿轨迹修改，arrow 指向要修改的对象，text 在对应位置添加指定文字。保留其余画面，勿绘制标记。\n'
export const isRegionEditPrompt = (text: string) => text.startsWith(prefix)

export function regionPrompt(regions: EditRegion[]) {
  if (!regions.length || regions.some((r) => !r.instruction.trim())) return ''
  return prefix + JSON.stringify(regions.map((r) => ({ ...r, instruction: r.instruction.trim() })))
}
function validPoint(p: Point) {
  return p && [p.x, p.y].every((n) => Number.isFinite(n) && n >= 0 && n <= 100)
}
export function readEditRegions(prompt: string): EditRegion[] {
  if (prompt.startsWith(prefix)) {
    try {
      const items: unknown = JSON.parse(prompt.slice(prefix.length))
      if (
        Array.isArray(items) &&
        items.length &&
        items.every(
          (r) =>
            r &&
            typeof r.instruction === 'string' &&
            validPoint(r) &&
            [r.width, r.height].every((n) => Number.isFinite(n) && n > 0) &&
            r.x + r.width <= 100 &&
            r.y + r.height <= 100 &&
            (!r.kind || ['mark', 'brush', 'arrow', 'text'].includes(r.kind)) &&
            (!r.points || (Array.isArray(r.points) && r.points.every(validPoint))),
        )
      )
        return items
    } catch {
      /* Legacy free-text prompts use the whole image. */
    }
  }
  return prompt ? [{ x: 0, y: 0, width: 100, height: 100, instruction: prompt }] : []
}
export function regionInstructions(prompt: string) {
  return readEditRegions(prompt)
    .map((r, i) => i + 1 + '. ' + r.instruction)
    .join('\n')
}

export function drawnRegion(kind: Exclude<RegionTool, 'eraser'>, path: Point[]): EditRegion {
  const first = path[0],
    last = path[path.length - 1]
  const points = kind === 'brush' ? path : [first, last]
  const xs = points.map((p) => p.x),
    ys = points.map((p) => p.y)
  const width = Math.max(...xs) - Math.min(...xs),
    height = Math.max(...ys) - Math.min(...ys)
  if ((width < 2 && height < 2) || kind === 'text')
    return {
      kind,
      x: Math.max(0, Math.min(first.x - 8, 84)),
      y: Math.max(0, Math.min(first.y - 8, 84)),
      width: 16,
      height: 16,
      instruction: '',
    }
  return {
    kind,
    x: Math.min(99, Math.min(...xs)),
    y: Math.min(99, Math.min(...ys)),
    width: Math.max(width, 1),
    height: Math.max(height, 1),
    ...(kind === 'brush' || kind === 'arrow' ? { points } : {}),
    instruction: '',
  }
}
