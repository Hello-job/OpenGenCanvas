import type { FFmpeg } from '@ffmpeg/ffmpeg'
import { textOverlay } from '@/components/video-editor/rendering/draw-text'
import { textOverlayFrames } from '@/components/video-editor/utils/text-overlay-frames'
import type { TextClip } from '@/components/video-editor/types'
/** One sequential PNG stream avoids opening a decoder for every subtitle sentence. */
export async function exportTextOverlays(
  ffmpeg: FFmpeg,
  clips: TextClip[],
  duration: number,
  frameRate: number,
  stream: number,
  size: { width: number; height: number },
  signal: AbortSignal,
) {
  const suffix = stream ? '-' + stream : ''
  const manifest = ['ffconcat version 1.0']
  const frames = textOverlayFrames(clips, duration, frameRate)
  for (const [index, frame] of frames.entries()) {
    signal.throwIfAborted()
    const name = `overlay${suffix}-${index}.png`
    const data = await textOverlay(frame.clips, size.width, size.height, frame.time)
    signal.throwIfAborted()
    await ffmpeg.writeFile(name, data, { signal })
    manifest.push(
      `file '${name}'`,
      'option framerate 1000',
      `duration ${(frame.duration || 0.001).toFixed(6)}`,
    )
  }
  const output = `overlays${suffix}.ffconcat`
  await ffmpeg.writeFile(output, manifest.join('\n'), { signal })
  return output
}
