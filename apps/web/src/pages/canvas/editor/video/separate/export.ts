import { withVideoEngine } from '../../../../../lib/media/video/engine'

export class MissingAudioTrackError extends Error {}

export async function separateVideo(src: string, signal: AbortSignal) {
  return withVideoEngine(src, signal, async (ffmpeg, engineSignal) => {
    let missingAudio = false
    ffmpeg.on('log', ({ message }) => {
      if (/matches no streams|does not contain any stream/i.test(message)) {
        missingAudio = true
      }
    })
    const exec = (args: string[]) =>
      ffmpeg.exec(['-y', '-i', 'input', ...args], 900_000, {
        signal: engineSignal,
      })
    const audioCode = await exec([
      '-map',
      '0:a:0',
      '-vn',
      '-c:a',
      'libmp3lame',
      '-b:a',
      '192k',
      'audio.mp3',
    ])
    engineSignal.throwIfAborted()
    if (missingAudio) throw new MissingAudioTrackError('视频没有音轨，无法分离')
    if (audioCode !== 0) throw new Error('音轨分离失败，请重试')
    let videoCode = await exec([
      '-map',
      '0:v:0',
      '-an',
      '-c:v',
      'copy',
      '-movflags',
      '+faststart',
      'video.mp4',
    ])
    if (videoCode !== 0) {
      videoCode = await exec([
        '-map',
        '0:v:0',
        '-an',
        '-c:v',
        'libx264',
        '-preset',
        'ultrafast',
        '-crf',
        '18',
        '-vf',
        'pad=ceil(iw/2)*2:ceil(ih/2)*2',
        '-pix_fmt',
        'yuv420p',
        '-movflags',
        '+faststart',
        'video.mp4',
      ])
    }
    if (videoCode !== 0) throw new Error('静音视频导出失败，请重试')
    const read = async (name: string, type: string) => {
      const data = await ffmpeg.readFile(name, 'binary', {
        signal: engineSignal,
      })
      engineSignal.throwIfAborted()
      if (typeof data === 'string' || !data.byteLength) throw new Error('分离结果为空，请重试')
      return new Blob([new Uint8Array(data)], { type })
    }
    return {
      video: await read('video.mp4', 'video/mp4'),
      audio: await read('audio.mp3', 'audio/mpeg'),
    }
  })
}
