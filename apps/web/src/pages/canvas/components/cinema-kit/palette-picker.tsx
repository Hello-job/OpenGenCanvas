import { Alert } from '@opengencanvas/ui/components/ui/alert'
import { useState, useRef } from 'react'
import { Palette, Plus, X, ImagePlus } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { cinemaPalettes } from '@/constants/cinema-kit'
import type { CinemaPalette } from '@/pages/canvas/editor/cinema-look'
import { cn } from '@opengencanvas/ui/lib/utils'

async function colorsFromFile(file: File) {
  const bitmap = await createImageBitmap(file)
  try {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 64
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('浏览器无法读取图片颜色')
    ctx.drawImage(bitmap, 0, 0, 64, 64)
    const { data } = ctx.getImageData(0, 0, 64, 64)
    const bins = new Map<number, { n: number; r: number; g: number; b: number }>()
    for (let i = 0; i < data.length; i += 4) {
      if (data[i + 3] < 128) continue
      const [r, g, b] = [data[i], data[i + 1], data[i + 2]]
      const key = ((r >> 5) << 6) | ((g >> 5) << 3) | (b >> 5)
      const bin = bins.get(key) ?? { n: 0, r: 0, g: 0, b: 0 }
      bin.n++
      bin.r += r
      bin.g += g
      bin.b += b
      bins.set(key, bin)
    }
    const colors = [...bins.values()]
      .sort((a, b) => b.n - a.n)
      .slice(0, 8)
      .map(
        (bin) =>
          '#' +
          [bin.r, bin.g, bin.b]
            .map((c) =>
              Math.round(c / bin.n)
                .toString(16)
                .padStart(2, '0'),
            )
            .join(''),
      )
    if (!colors.length) throw new Error('图片中没有可提取的颜色')
    return colors
  } finally {
    bitmap.close()
  }
}

export function PalettePicker({
  value,
  save,
  onBack,
}: {
  value?: CinemaPalette
  save: (next?: CinemaPalette) => void
  onBack?: () => void
}) {
  const [draft, setDraft] = useState(onBack ? customPalette(value) : value)
  const [custom, setCustom] = useState(!!onBack)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const presets =
    value &&
    !cinemaPalettes.some((p) => p.name === value.name && p.colors.join() === value.colors.join())
      ? [value, ...cinemaPalettes]
      : cinemaPalettes
  return (
    <>
      <div className="min-h-0 overflow-y-auto p-1">
        {custom && draft ? (
          <div className="grid gap-4">
            <Input
              aria-label="配色名称"
              maxLength={64}
              placeholder="配色名称"
              value={draft.name}
              onChange={(e) => setDraft({ ...draft, name: e.target.value })}
            />
            <div className="flex flex-wrap gap-2">
              {draft.colors.map((color, i) => (
                <div key={i} className="grid justify-items-center">
                  <input
                    type="color"
                    value={color}
                    aria-label={'颜色 ' + (i + 1)}
                    className="h-14 w-14 rounded-control"
                    onChange={(e) =>
                      setDraft({
                        ...draft,
                        colors: draft.colors.map((c, k) => (k === i ? e.target.value : c)),
                      })
                    }
                  />
                  <Button
                    size="icon"
                    variant="ghost"
                    disabled={draft.colors.length === 1}
                    aria-label={'移除颜色 ' + (i + 1)}
                    onClick={() =>
                      setDraft({ ...draft, colors: draft.colors.filter((_, k) => k !== i) })
                    }
                  >
                    <X className="size-3.5" />
                  </Button>
                </div>
              ))}
              {draft.colors.length < 8 && (
                <Button
                  variant="ghost"
                  size="icon"
                  aria-label="添加颜色"
                  onClick={() => setDraft({ ...draft, colors: [...draft.colors, '#808080'] })}
                >
                  <Plus className="size-3.5" />
                </Button>
              )}
            </div>
            <Input
              type="file"
              accept="image/*"
              aria-label="从图片创建配色"
              className="hidden"
              ref={file}
              onChange={async (e) => {
                const image = e.target.files?.[0]
                e.target.value = ''
                if (!image) return
                setError('')
                setLoading(true)
                try {
                  const colors = await colorsFromFile(image)
                  setDraft((current) => current && { ...current, colors })
                } catch (e) {
                  setError(e instanceof Error ? '取色失败：' + e.message : '无法读取图片')
                } finally {
                  setLoading(false)
                }
              }}
            />
            <Button
              variant="secondary"
              className="w-fit"
              disabled={loading}
              onClick={() => file.current?.click()}
            >
              <ImagePlus className="size-3.5" />
              从图片创建
            </Button>
            {error && <Alert>{error}</Alert>}
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Button
              variant="ghost"
              className="flex h-auto min-h-24 flex-col gap-2 rounded-content bg-secondary"
              onClick={() => {
                setCustom(true)
                setDraft(customPalette(draft))
              }}
            >
              <Palette className="size-3.5" />
              创建配色
            </Button>
            {presets.map((p) => (
              <Button
                key={p.name + p.colors.join()}
                variant="ghost"
                aria-pressed={
                  draft === p || (draft?.name === p.name && draft.colors.join() === p.colors.join())
                }
                className="flex h-auto min-w-0 flex-col gap-2 p-1 font-normal"
                onClick={() => setDraft(p)}
              >
                <span
                  className={cn(
                    'block w-full overflow-hidden rounded-control bg-secondary',
                    draft?.name === p.name &&
                      draft.colors.join() === p.colors.join() &&
                      'ring-1 ring-selection',
                  )}
                >
                  <span
                    className="relative isolate block aspect-video overflow-hidden"
                    style={{ backgroundColor: p.colors[0] }}
                  >
                    <img
                      src="/tool-examples/landscape-low-resolution.webp"
                      alt=""
                      className="size-full object-cover mix-blend-luminosity"
                    />
                  </span>
                  <span className="flex gap-1 p-1">
                    {p.colors.map((c, i) => (
                      <span
                        key={i}
                        className="h-3 min-w-0 flex-1 rounded-full first:grow-2"
                        style={{ backgroundColor: c }}
                      />
                    ))}
                  </span>
                </span>
                <span className="max-w-full truncate">{p.name}</span>
              </Button>
            ))}
          </div>
        )}
      </div>
      <footer className="flex justify-end gap-2">
        {value && (
          <Button variant="ghost" onClick={() => save(undefined)}>
            清除
          </Button>
        )}
        {custom && (
          <Button
            variant="ghost"
            onClick={() => {
              if (onBack) return onBack()
              setCustom(false)
              setDraft(value)
              setError('')
            }}
          >
            返回
          </Button>
        )}
        <Button
          disabled={loading || !draft?.name.trim()}
          onClick={() => draft && save({ ...draft, name: draft.name.trim() })}
        >
          确认
        </Button>
      </footer>
    </>
  )
}

function customPalette(value?: CinemaPalette) {
  return {
    name: '自定义配色',
    colors: [...(value?.colors ?? ['#4b90e2', '#9a9aee', '#4bd7e2', '#924ae2', '#4ae2a6'])],
  }
}
