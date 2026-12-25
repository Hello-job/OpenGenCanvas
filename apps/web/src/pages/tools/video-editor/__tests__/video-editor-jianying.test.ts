import { describe, expect, it } from 'vitest'
import type { MediaClip, TextClip, VideoEditDocument } from '@/components/video-editor/types'
import { jianyingDraftFiles } from '../utils/export-jianying'

const video: MediaClip = {
  id: 'first',
  kind: 'video',
  source: {
    id: 'source',
    label: '素材.mp4',
    url: 'Resources/media-1.mp4',
    kind: 'video',
    duration: 20,
    width: 1920,
    height: 1080,
  },
  start: 1,
  in: 2,
  out: 6,
  speed: 2,
  volume: 0.5,
  muted: true,
  fadeIn: 0,
  fadeOut: 0,
}

describe('Jianying draft export', () => {
  it('registers a shared file and preserves distinct video and detached audio tracks', () => {
    const audio: MediaClip = {
      ...video,
      id: 'audio',
      kind: 'audio',
      muted: false,
      fadeIn: 0.25,
    }
    const image: MediaClip = {
      ...video,
      id: 'overlay',
      overlay: true,
      source: {
        ...video.source,
        id: 'image',
        kind: 'image',
        url: 'Resources/media-2.png',
        duration: 5,
      },
      start: 2,
      in: 0,
      out: 7,
      speed: 1,
      transform: { x: 0.75, y: 0.25, scale: 0.5, scaleY: 0.25 },
      opacity: 0.6,
    }
    const doc: VideoEditDocument = {
      version: 1,
      aspectRatio: '9:16',
      frameRate: 25,
      clips: [video, audio, image],
    }
    const files = jianyingDraftFiles(
      doc,
      '剪映草稿',
      new Map([[video.source.url, { channels: 2, sampleRate: 48000 }]]),
    )
    const draft = JSON.parse(files['draft_content.json'])
    const metadata = JSON.parse(files['draft_meta_info.json'])
    const mac = JSON.parse(files['draft_info.json'])
    expect(draft.platform.os).toBe('windows')
    expect(mac.platform.os).toBe('mac')
    expect(mac.last_modified_platform).toEqual(mac.platform)
    expect(mac).toEqual({
      ...draft,
      platform: mac.platform,
      last_modified_platform: mac.platform,
      new_version: mac.new_version,
    })
    expect(metadata.tm_draft_create).toBeGreaterThan(1_000_000_000_000_000)
    expect(metadata.tm_draft_modified).toBe(metadata.tm_draft_create)
    expect(draft).toMatchObject({
      name: '剪映草稿',
      canvas_config: { width: 1080, height: 1920 },
      duration: 9_000_000,
      fps: 25,
    })
    expect(metadata).toMatchObject({
      draft_id: draft.id,
      tm_duration: draft.duration,
    })
    expect(
      metadata.draft_materials[0].value
        .map((record: { file_Path: string }) => record.file_Path)
        .sort(),
    ).toEqual(['./Resources/media-1.mp4', './Resources/media-2.png'])

    const [videoMaterial, imageMaterial] = draft.materials.videos
    const [audioMaterial] = draft.materials.audios
    expect(videoMaterial).toMatchObject({
      path: expect.stringMatching(
        /^##_draftpath_placeholder_[A-F0-9-]+_##\/Resources\/media-1\.mp4$/,
      ),
      type: 'video',
      has_audio: true,
    })
    expect(audioMaterial).toMatchObject({
      path: videoMaterial.path,
      type: 'extract_music',
    })
    expect(imageMaterial).toMatchObject({
      type: 'photo',
      duration: 9_000_000,
      has_audio: false,
    })
    const [audioTrack, videoTrack, overlayTrack] = draft.tracks
    expect(videoTrack.segments[0]).toMatchObject({
      material_id: videoMaterial.id,
      source_timerange: { start: 2_000_000, duration: 4_000_000 },
      target_timerange: { start: 1_000_000, duration: 2_000_000 },
      speed: 2,
      volume: 0,
    })
    expect(audioTrack.segments[0]).toMatchObject({
      material_id: audioMaterial.id,
      volume: 0.5,
      extra_material_refs: expect.arrayContaining([draft.materials.audio_fades[0].id]),
    })
    expect(draft.materials.audio_fades[0].fade_in_duration).toBe(250_000)
    expect(draft.materials.speeds.map((entry: { speed: number }) => entry.speed)).toEqual([2, 2])
    expect(overlayTrack.segments[0].clip).toMatchObject({
      transform: { x: 0.5, y: 0.5 },
      scale: { x: 0.5, y: 0.25 },
      alpha: 0.6,
    })
  })

  it('keeps overlapping clips on independent lanes and exports editable UTF-16 text ranges', () => {
    const text: TextClip = {
      id: 'caption',
      kind: 'text',
      textType: 'subtitle',
      text: '汉字🎬',
      start: 1,
      duration: 2,
      fontSize: 40,
      color: '#ff0000',
      x: 0.5,
      y: 0.8,
    }
    const doc: VideoEditDocument = {
      version: 1,
      clips: [video, { ...video, id: 'overlap', start: 1.5 }, text],
    }
    const files = jianyingDraftFiles(doc, '测试', new Map())
    const draft = JSON.parse(files['draft_content.json'])
    expect(draft.tracks.map((track: { type: string }) => track.type)).toEqual([
      'video',
      'video',
      'text',
    ])
    expect(draft.materials.videos).toHaveLength(1)
    expect(draft.materials.texts[0].type).toBe('subtitle')
    const content = JSON.parse(draft.materials.texts[0].content)
    expect(content).toMatchObject({
      text: '汉字🎬',
      styles: [
        {
          range: [0, 4],
          fill: { content: { solid: { color: [1, 0, 0] } } },
        },
      ],
    })
    expect(draft.tracks[2].segments[0]).toMatchObject({
      material_id: draft.materials.texts[0].id,
      target_timerange: { start: 1_000_000, duration: 2_000_000 },
    })
  })
})
