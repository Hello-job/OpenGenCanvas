import { useEffect, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { readMediaAssetBytes } from '@/services/api/media-assets'
import type { ToolWorkspaceProps } from '../../tools/workspace-context'
import { ProductionDialog, useProductionTool, canvasBlob, downloadBlob } from './dialog'
import { ImageRemix } from './remix'

export const Upscale = (props: ToolWorkspaceProps) => <Raster {...props} upscale />
export const Grade = (props: ToolWorkspaceProps) => <Raster {...props} upscale={false} />
const fields = [
  ['brightness', '亮度', 0, 200],
  ['contrast', '对比度', 0, 200],
  ['saturate', '饱和度', 0, 250],
  ['hue', '色相', -180, 180],
  ['sepia', '暖调', 0, 100],
] as const
const neutral = { brightness: 100, contrast: 100, saturate: 100, hue: 0, sepia: 0 }

function Raster(props: ToolWorkspaceProps & { upscale: boolean }) {
  const tool = useProductionTool(props),
    { setError } = tool,
    asset = tool.node?.data.result
  const [source, setSource] = useState<HTMLImageElement>()
  const [preview, setPreview] = useState<HTMLCanvasElement | null>(null)
  const [grade, setGrade] = useState(neutral),
    [original, setOriginal] = useState(false),
    [format, setFormat] = useState('image/png')
  const [target, setTarget] = useState(
    () => [2048, 4096, 8192].find((n) => n > Math.max(asset?.width ?? 0, asset?.height ?? 0)) ?? 0,
  )
  const [w, setW] = useState(asset?.width ?? 0),
    [h, setH] = useState(asset?.height ?? 0)
  const filter =
    'brightness(' +
    grade.brightness +
    '%) contrast(' +
    grade.contrast +
    '%) saturate(' +
    grade.saturate +
    '%) hue-rotate(' +
    grade.hue +
    'deg) sepia(' +
    grade.sepia +
    '%)'
  const label = props.upscale ? '超分辨率' : '图片调色'
  useEffect(() => {
    if (!asset) return
    let alive = true,
      url = ''
    void readMediaAssetBytes(asset)
      .then(async (bytes) => {
        if (!alive) return
        const image = new Image()
        url = URL.createObjectURL(new Blob([new Uint8Array(bytes)], { type: asset.contentType }))
        image.src = url
        await image.decode()
        if (alive) setSource(image)
      })
      .catch(() => setError('原图读取失败'))
    return () => {
      alive = false
      if (url) URL.revokeObjectURL(url)
    }
  }, [asset, setError])
  useEffect(() => {
    if (!preview || !source) return
    const canvas = preview

    const ctx = canvas.getContext('2d')!
    ctx.filter = original ? 'none' : filter
    ctx.drawImage(source, 0, 0, canvas.width, canvas.height)
  }, [source, original, filter, preview])
  if (!asset || !tool.node) return null
  const scale = Math.min(1024 / asset.width, 720 / asset.height, 1)
  const edge = Math.max(asset.width, asset.height)
  const width = props.upscale ? Math.round((asset.width * target) / edge) : w
  const height = props.upscale ? Math.round((asset.height * target) / edge) : h
  async function render() {
    if (
      !source ||
      !Number.isInteger(width) ||
      !Number.isInteger(height) ||
      Math.min(width, height) < 1 ||
      Math.max(width, height) > 8192 ||
      width * height > 33554432
    )
      throw new Error('尺寸无效，最长边最多 8192，像素总数最多 3355 万')
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    if (format === 'image/jpeg') {
      ctx.fillStyle = '#fff'
      ctx.fillRect(0, 0, width, height)
    }
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.filter = filter
    ctx.drawImage(source, 0, 0, width, height)
    return canvasBlob(canvas, format)
  }
  return (
    <ProductionDialog {...tool.dialog} title={label}>
      <div className="grid gap-4 md:grid-cols-[1fr_260px]">
        <canvas
          ref={setPreview}
          width={Math.max(1, Math.round(asset.width * scale))}
          height={Math.max(1, Math.round(asset.height * scale))}
          className="max-h-[60vh] w-full self-center rounded-control object-contain"
        />
        <section className="space-y-3">
          <p>
            原图 {asset.width} × {asset.height}
          </p>
          {props.upscale ? (
            <div className="flex gap-2">
              {[2048, 4096, 8192].map((value) => (
                <Button
                  className="h-8"
                  key={value}
                  variant={value === target ? undefined : 'ghost'}
                  disabled={value <= edge}
                  onClick={() => setTarget(value)}
                >
                  {value / 1024}K
                </Button>
              ))}
            </div>
          ) : (
            <>
              <div className="flex flex-wrap gap-1">
                {[
                  { name: '清透', values: { brightness: 106, contrast: 104, saturate: 107 } },
                  { name: '暖阳', values: { brightness: 104, sepia: 24, saturate: 120 } },
                  { name: '胶片', values: { contrast: 116, sepia: 18, saturate: 81 } },
                  { name: '黑白', values: { saturate: 0, contrast: 122 } },
                ].map((preset) => (
                  <Button
                    key={preset.name}
                    variant="ghost"
                    className="h-8"
                    onClick={() => {
                      setGrade({ ...neutral, ...preset.values })
                      setOriginal(false)
                    }}
                  >
                    {preset.name}
                  </Button>
                ))}
              </div>
              {fields.map(([key, name, min, max]) => (
                <label key={key} className="block">
                  {name} · {grade[key]}
                  <input
                    type="range"
                    className="block w-full"
                    min={min}
                    max={max}
                    value={grade[key]}
                    onChange={(e) => setGrade({ ...grade, [key]: +e.target.value })}
                  />
                </label>
              ))}
              <Button className="h-8" variant="ghost" onClick={() => setOriginal(!original)}>
                {original ? '查看调色' : '对比原图'}
              </Button>
              <Button className="h-8" variant="ghost" onClick={() => setGrade(neutral)}>
                重置
              </Button>
              <div className="flex items-center gap-2">
                <input
                  className="h-8 w-24 rounded-control bg-field px-2"
                  aria-label="宽度"
                  type="number"
                  value={w}
                  onChange={(e) => setW(+e.target.value)}
                />
                ×
                <input
                  className="h-8 w-24 rounded-control bg-field px-2"
                  aria-label="高度"
                  type="number"
                  value={h}
                  onChange={(e) => setH(+e.target.value)}
                />
              </div>
            </>
          )}
          <p>
            {width} × {height} · 本地处理，免积分
          </p>
          <select
            aria-label="图片格式"
            className="h-8 rounded-control bg-field px-2"
            value={format}
            onChange={(e) => setFormat(e.target.value)}
          >
            <option value="image/png">PNG</option>
            <option value="image/jpeg">JPEG · 白底</option>
          </select>
          <div className="flex gap-1">
            <Button
              className="h-8"
              variant="ghost"
              disabled={!source || !width}
              onClick={() =>
                void render()
                  .then((blob) =>
                    downloadBlob(blob, label + (format === 'image/png' ? '.png' : '.jpg')),
                  )
                  .catch((e) => tool.setError(e.message))
              }
            >
              下载
            </Button>
            <Button
              className="h-8"
              disabled={tool.dialog.busy || !source || !width}
              onClick={() => void tool.run(async () => tool.output(await render(), label))}
            >
              保存到画布
            </Button>
          </div>
        </section>
      </div>
      {props.upscale && target > 0 && <ImageRemix {...props} target={target} />}
    </ProductionDialog>
  )
}
