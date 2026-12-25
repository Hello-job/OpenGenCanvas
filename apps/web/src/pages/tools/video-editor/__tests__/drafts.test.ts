import { it, expect } from 'vitest'
import { sourceKey, rememberedSources } from '@/components/video-editor/hooks/use-connected-sources'
import { createSubtitle } from '@/components/video-editor/utils/subtitles'
import type { MediaClip, VideoEditDocument } from '@/components/video-editor/types'
import { rebindFiles } from '../runtime/drafts'

it('rebinds clip URLs and import history together without restoring deleted clips or changing canvas media', () => {
  const local: MediaClip = {
    id: 'a',
    kind: 'video',
    source: {
      id: 'local:a',
      kind: 'video',
      label: 'A',
      url: 'blob:a',
      width: 480,
      height: 270,
      duration: 3,
    },
    in: 0,
    out: 2,
    start: 0,
    muted: false,
    speed: 1,
    volume: 1,
    fadeIn: 0,
    fadeOut: 0,
  }
  const other: MediaClip = {
    ...local,
    id: 'b',
    source: { ...local.source, id: 'canvas', url: '/media/b' },
    start: 2,
  }
  const doc: VideoEditDocument = {
    version: 1,
    clips: [local, other, createSubtitle('s', '字幕', 0, 1)],
    importedSources: [
      sourceKey('local:a', 'blob:a'),
      sourceKey('local:c', 'blob:c'),
      sourceKey('canvas', '/media/b'),
    ],
  }
  const stored = rebindFiles(
    doc,
    new Map([
      ['local:a', ''],
      ['local:c', ''],
    ]),
  )
  expect(JSON.stringify(stored)).not.toContain('blob:')
  expect(local.source.url).toBe('blob:a')
  const restored = rebindFiles(
    stored,
    new Map([
      ['local:a', 'blob:new-a'],
      ['local:c', 'blob:new-c'],
    ]),
  )
  expect(restored.clips).toMatchObject([{ source: { url: 'blob:new-a' } }, other, doc.clips[2]])
  expect(rememberedSources(restored)).toEqual([
    sourceKey('local:a', 'blob:new-a'),
    sourceKey('local:c', 'blob:new-c'),
    sourceKey('canvas', '/media/b'),
  ])
})
