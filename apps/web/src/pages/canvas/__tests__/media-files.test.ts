import { describe, expect, it } from 'vitest'
import { mediaKind, validateMediaFile } from '@/pages/canvas/editor/media/files'

describe('canvas media uploads', () => {
  it.each([
    ['video/mp4', 'movie.mp4'],
    ['video/quicktime', 'movie.mov'],
    ['video/webm', 'movie.webm'],
    ['', 'movie.MKV'],
    ['application/octet-stream', 'movie.mov'],
  ])('accepts video MIME/extension %s %s', (type, name) => {
    expect(validateMediaFile({ type, name, size: 1024 })).toBe('video')
  })
  it('keeps each format and size constraint, without trusting an unrelated MIME type', () => {
    expect(mediaKind({ type: 'audio/mpeg', name: 'sound.mp3' })).toBe('audio')
    expect(mediaKind({ type: 'image/webp', name: 'picture.webp' })).toBe('image')
    expect(mediaKind({ type: 'text/html', name: 'spoof.mp4' })).toBeUndefined()
    expect(() =>
      validateMediaFile({ type: 'video/mp4', name: 'movie.mp4', size: 257 * 1024 * 1024 }),
    ).toThrow('256 MB')
    expect(() =>
      validateMediaFile({ type: 'audio/mpeg', name: 'sound.mp3', size: 33 * 1024 * 1024 }),
    ).toThrow('32 MB')
    expect(() => validateMediaFile({ type: 'image/png', name: 'empty.png', size: 0 })).toThrow(
      '文件为空',
    )
  })
  it.each(['audio/wav', 'audio/x-wav', 'audio/wave', '', 'application/octet-stream'])(
    'accepts WAV uploads with %s',
    (type) => {
      expect(validateMediaFile({ type, name: 'recording.WAV', size: 44 })).toBe('audio')
      expect(mediaKind({ type: 'text/html', name: 'spoof.wav' })).toBeUndefined()
    },
  )
})
