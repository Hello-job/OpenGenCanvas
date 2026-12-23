import { withVideoEngine } from '@/lib/media/video/engine'
import { inspectVideo } from '@/lib/media/video/metadata'
import type { VideoAsset } from '@/types/video-tool'

import { upscaleIssue, upscaleSize, type UpscaleResolution } from './upscale-size'

export { upscaleIssue, upscaleSize, type UpscaleResolution } from './upscale-size'
export type UpscaleMethod = 'neural' | 'lanczos'

// storage.InspectVideo accepts MP4 files up to 256 MiB. Stop the worker instead of
// using ffmpeg -fs, which can report success with a truncated video.
const maxVideoBytes = 256 * 1024 * 1024
const sizeError = '成片超过 256 MiB，请缩短原片或降低输出清晰度'
const neuralPixelBudget = 24000
const even = (n: number) => Math.max(2, Math.round(n / 2) * 2)

function upscaleFilter(width: number, height: number, output: string, method: UpscaleMethod) {
  const resample = 'scale=' + output + ':flags=lanczos,setsar=1'
  if (method === 'lanczos') return '[0:v:0]' + resample + '[video]'
  const neural = 'format=yuv420p,sr=dnn_backend=native:model=espcn.model'
  const ratio = Math.sqrt(neuralPixelBudget / (width * height))
  if (ratio >= 1) return '[0:v:0]' + neural + ',' + resample + '[video]'

  const w = even(width * ratio)
  const h = even(height * ratio)
  // Run the CNN on a bounded working image. Add its learned residual to a full-resolution
  // resample of the original, retaining detail that would be discarded by downscaling alone.
  return [
    '[0:v:0]split[original][input]',
    '[input]scale=' + w + ':' + h + ':flags=area,format=yuv420p,split[model][baseline]',
    '[model]' + neural + '[prediction]',
    '[baseline]scale=' + w * 2 + ':' + h * 2 + ':flags=bicubic[interpolated]',
    '[prediction][interpolated]blend=all_mode=grainextract[detail]',
    '[detail]' + resample + '[scaled_detail]',
    '[original]' + resample + ',format=yuv420p[base]',
    '[base][scaled_detail]blend=all_mode=grainmerge[video]',
  ].join(';')
}

export async function upscaleVideo(
  source: VideoAsset,
  resolution: UpscaleResolution,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
  method: UpscaleMethod = 'neural',
): Promise<Blob> {
  signal.throwIfAborted()
  onProgress(0)
  let exceededSize = false
  try {
    return await withVideoEngine(source.url, signal, async (engine, active) => {
      const media = await inspectVideo(engine, 'input', active)
      const issue = upscaleIssue(media.displayWidth, media.displayHeight, resolution)
      if (issue) throw new Error(issue)
      const size = upscaleSize(media.displayWidth, media.displayHeight, resolution)
      const output = size.width + ':' + size.height
      if (method === 'neural') {
        const response = await fetch('/video-models/espcn-x2-v1.model', { signal: active })
        if (!response.ok) throw new Error('超分模型读取失败，请重试')
        await engine.writeFile('espcn.model', new Uint8Array(await response.arrayBuffer()), {
          signal: active,
        })
      }
      engine.on('log', ({ message }) => {
        if (message.startsWith('total_size=') && Number(message.slice(11)) > maxVideoBytes) {
          exceededSize = true
          engine.terminate()
        }
      })
      let percent = 0
      engine.on('progress', ({ time }) => {
        const next = Math.min(99, Math.floor(time / (media.duration * 10000)))
        if (next > percent && !active.aborted) {
          percent = next
          onProgress(next)
        }
      })
      const status = await engine.exec(
        [
          '-progress',
          'pipe:1',
          '-i',
          'input',
          '-filter_complex',
          upscaleFilter(media.width, media.height, output, method),
          '-map',
          '[video]',
          '-map',
          '0:a?',
          '-c:a',
          'copy',
          '-c:v',
          'libx264',
          '-preset',
          'ultrafast',
          '-tune',
          'zerolatency',
          '-crf',
          '20',
          '-pix_fmt',
          'yuv420p',
          '-vsync',
          'vfr',
          '-movflags',
          '+faststart',
          'enhanced.mp4',
        ],
        -1,
        { signal: active },
      )
      active.throwIfAborted()
      if (status !== 0) throw new Error('视频超清处理失败，请重试或更换模式')
      const data = await engine.readFile('enhanced.mp4', 'binary', { signal: active })
      if (typeof data === 'string' || !data.byteLength) throw new Error('视频导出为空')
      if (data.byteLength > maxVideoBytes) throw new Error(sizeError)
      // The worker transfers the output buffer to this thread. Avoid another full-size copy.
      const bytes = new Uint8Array(data.buffer as ArrayBuffer, data.byteOffset, data.byteLength)
      const result = new Blob([bytes], { type: 'video/mp4' })
      onProgress(100)
      return result
    })
  } catch (error) {
    signal.throwIfAborted()
    if (exceededSize) throw new Error(sizeError)
    if (error instanceof Error) throw error
    throw new Error('浏览器无法完成视频编码，请缩短原片或选择快速模式')
  }
}
