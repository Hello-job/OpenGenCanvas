import {
  clipDuration,
  clipHidden,
  clipMuted,
  EDIT_FRAME_RATE,
  previewDuration,
  projectSize,
  timelineRows,
} from '@/components/video-editor/utils/timeline'
import { DEFAULT_CLIP_TRANSFORM } from '@/components/video-editor/utils/preview-geometry'
import type {
  EditClip,
  MediaClip,
  TextClip,
  VideoEditDocument,
} from '@/components/video-editor/types'
import { hexToRgb } from '@/components/video-editor/utils/color'

// 剪映可搬迁草稿的目录占位符，由桌面端解析为草稿所在目录。
const draftRoot = '##_draftpath_placeholder_0E685133-18CE-45ED-8CB8-2904A212EC80_##'
const microseconds = (seconds: number) => Math.round(seconds * 1_000_000)
const draftId = () =>
  crypto
    .randomUUID()
    .replaceAll('-', '')
    .replace(/^(\w{8})(\w{4})(\w{4})(\w{4})(\w{12})$/, '$1-$2-$3-$4-$5')
    .toUpperCase()

const unusedMaterialTypes = [
  'ai_translates',
  'audio_balances',
  'audio_effects',
  'audio_track_indexes',
  'beats',
  'canvases',
  'chromas',
  'color_curves',
  'digital_humans',
  'drafts',
  'effects',
  'flowers',
  'green_screens',
  'handwrites',
  'hsl',
  'images',
  'log_color_wheels',
  'loudnesses',
  'manual_deformations',
  'masks',
  'common_mask',
  'material_animations',
  'material_colors',
  'multi_language_refs',
  'placeholders',
  'plugin_effects',
  'primary_color_wheels',
  'realtime_denoises',
  'shapes',
  'smart_crops',
  'smart_relights',
  'sound_channel_mappings',
  'stickers',
  'tail_leaders',
  'text_templates',
  'time_marks',
  'transitions',
  'video_effects',
  'video_trackings',
  'vocal_beautifys',
  'vocal_separations',
]

function placement(x: number, y: number, alpha = 1, scaleX = 1, scaleY = scaleX) {
  return {
    alpha,
    flip: { horizontal: false, vertical: false },
    rotation: 0,
    scale: { x: scaleX, y: scaleY },
    transform: { x: 2 * x - 1, y: 1 - 2 * y },
  }
}

function textMaterial(clip: TextClip, id: string) {
  const { r, g, b } = hexToRgb(clip.color)
  // 剪映的字号以默认 8 对应约 40 px 换算，文字本身保留可编辑。
  const size = (clip.fontSize * (clip.textScale ?? 100)) / 500
  const content = JSON.stringify({
    text: clip.text,
    styles: [
      {
        range: [0, clip.text.length],
        size,
        bold: clip.bold ?? (clip.fontWeight ?? 600) >= 600,
        italic: Boolean(clip.italic),
        underline: false,
        strokes: [],
        fill: {
          alpha: 1,
          content: {
            render_type: 'solid',
            solid: { alpha: 1, color: [r / 255, g / 255, b / 255] },
          },
        },
      },
    ],
  })
  const alignments = { left: 0, center: 1, right: 2 }
  return {
    id,
    type: clip.textType === 'subtitle' ? 'subtitle' : 'text',
    content,
    alignment: alignments[clip.align ?? 'center'],
    check_flag: 15,
    font_size: size,
    text_color: clip.color,
    global_alpha: (clip.textOpacity ?? 100) / 100,
    line_feed: 1,
    line_max_width: (clip.maxWidth ?? 95) / 100,
    line_spacing: 0.02,
    typesetting: 0,
  }
}

function lanesFor(clips: EditClip[]) {
  const lanes: Array<{ end: number; items: EditClip[] }> = []
  for (const clip of [...clips].sort((a, b) => a.start - b.start)) {
    let lane = lanes.find(({ end }) => end <= microseconds(clip.start))
    if (!lane) {
      lane = { end: 0, items: [] }
      lanes.push(lane)
    }
    lane.items.push(clip)
    lane.end = microseconds(clip.start + clipDuration(clip))
  }
  return lanes
}

export function jianyingDraftFiles(
  doc: VideoEditDocument,
  name: string,
  audioSources: ReadonlyMap<string, { channels: number; sampleRate: number }>,
): Record<string, string> {
  const { width, height } = projectSize(doc)
  const duration = microseconds(previewDuration(doc))
  const now = Date.now()
  const id = draftId()
  const materials = {
    ...Object.fromEntries(unusedMaterialTypes.map((kind) => [kind, []])),
    videos: [] as object[],
    audios: [] as object[],
    texts: [] as object[],
    speeds: [] as object[],
    audio_fades: [] as object[],
  }
  const ids = new Map<string, string>()
  const records = new Map<string, { id: string; record: object }>()

  function mediaMaterial(clip: MediaClip) {
    const { source } = clip
    const key = `${clip.kind}:${source.url}`
    const existing = ids.get(key)
    if (existing) return existing

    const materialId = draftId()
    ids.set(key, materialId)
    const type = source.kind === 'image' ? 'photo' : source.kind
    const sourceDuration =
      type === 'photo'
        ? Math.max(microseconds(source.duration), duration)
        : microseconds(source.duration)
    let asset = records.get(source.url)
    if (!asset) {
      const assetId = draftId()
      asset = {
        id: assetId,
        record: {
          id: assetId,
          type: 0,
          metetype: type === 'audio' ? 'music' : type,
          file_Path: `./${source.url}`,
          extra_info: source.url.split('/').at(-1),
          duration: sourceDuration,
          width: source.width,
          height: source.height,
          create_time: Math.floor(now / 1000),
          import_time: Math.floor(now / 1000),
          import_time_ms: now,
          item_source: 1,
          md5: '',
          roughcut_time_range: { start: 0, duration: sourceDuration },
          sub_time_range: { start: -1, duration: -1 },
        },
      }
      records.set(source.url, asset)
    }

    const local = {
      id: materialId,
      local_material_id: asset.id,
      category_id: '',
      category_name: 'local',
      duration: sourceDuration,
      path: `${draftRoot}/${source.url}`,
    }
    if (clip.kind === 'audio') {
      materials.audios.push({
        ...local,
        type: 'extract_music',
        name: source.label,
        app_id: 0,
        check_flag: 3,
        copyright_limit_type: 'none',
        effect_id: '',
        formula_id: '',
        music_id: materialId,
        source_platform: 0,
        wave_points: [],
      })
    } else {
      materials.videos.push({
        ...local,
        type,
        material_id: materialId,
        material_name: source.label,
        width: source.width,
        height: source.height,
        has_audio: type === 'video' && audioSources.has(source.url),
        audio_fade: null,
        check_flag: 63487,
        crop_ratio: 'free',
        crop_scale: 1,
        crop: {
          upper_left_x: 0,
          upper_left_y: 0,
          upper_right_x: 1,
          upper_right_y: 0,
          lower_left_x: 0,
          lower_left_y: 1,
          lower_right_x: 1,
          lower_right_y: 1,
        },
        media_path: '',
      })
    }
    return materialId
  }

  function segment(clip: EditClip, renderIndex: number) {
    const targetStart = microseconds(clip.start)
    const length = microseconds(clip.start + clipDuration(clip)) - targetStart
    const base = {
      id: draftId(),
      target_timerange: { start: targetStart, duration: length },
      common_keyframes: [],
      keyframe_refs: [],
      track_render_index: 0,
      track_attribute: 0,
      render_index: renderIndex,
      visible: !clipHidden(doc, clip),
      reverse: false,
      is_tone_modify: false,
      enable_adjust: true,
      enable_color_curves: true,
      enable_color_wheels: true,
      enable_lut: true,
    }
    if (clip.kind === 'text') {
      const materialId = draftId()
      materials.texts.push(textMaterial(clip, materialId))
      return {
        ...base,
        material_id: materialId,
        source_timerange: { start: 0, duration: length },
        extra_material_refs: [],
        clip: placement(clip.x, clip.y),
        speed: 1,
        volume: 1,
      }
    }

    const materialId = mediaMaterial(clip)
    const still = clip.source.kind === 'image'
    const speed = still ? 1 : clip.speed
    const references: string[] = []
    if (speed !== 1) {
      const speedId = draftId()
      materials.speeds.push({
        id: speedId,
        type: 'speed',
        speed,
        mode: 0,
        curve_speed: null,
      })
      references.push(speedId)
    }
    if (!still && !clip.fadeRange && (clip.fadeIn || clip.fadeOut)) {
      const fadeId = draftId()
      materials.audio_fades.push({
        id: fadeId,
        type: 'audio_fade',
        fade_type: 0,
        fade_in_duration: Math.min(length, microseconds(clip.fadeIn)),
        fade_out_duration: Math.min(length, microseconds(clip.fadeOut)),
      })
      references.push(fadeId)
    }
    const transform = clip.transform ?? DEFAULT_CLIP_TRANSFORM
    const scaleY = clip.transform?.scaleY ?? transform.scale
    return {
      ...base,
      material_id: materialId,
      source_timerange: still
        ? { start: 0, duration: length }
        : {
            start: microseconds(clip.in),
            duration: microseconds(clip.out) - microseconds(clip.in),
          },
      extra_material_refs: references,
      clip:
        clip.kind === 'video'
          ? placement(transform.x, transform.y, clip.opacity ?? 1, transform.scale, scaleY)
          : null,
      uniform_scale: { on: transform.scale === scaleY, value: transform.scale },
      speed,
      volume: still || clipMuted(doc, clip) ? 0 : clip.volume,
      last_nonzero_volume: clip.volume || 1,
    }
  }

  const rows = timelineRows(doc).reverse()
  const tracks = rows
    .flatMap(({ id: rowId, kind, clips }) =>
      lanesFor(clips).map(({ items }) => ({ rowId, kind, items })),
    )
    .map(({ rowId, kind, items }, renderIndex) => ({
      id: draftId(),
      type: kind,
      name: '',
      attribute: Number(Boolean(doc.tracks?.[rowId]?.muted)),
      flag: 0,
      is_default_name: true,
      segments: items.map((item) => segment(item, renderIndex)),
    }))

  const content = {
    id,
    name,
    canvas_config: { width, height, ratio: 'original' },
    duration,
    fps: doc.frameRate ?? EDIT_FRAME_RATE,
    create_time: 0,
    update_time: 0,
    version: 360000,
    color_space: 0,
    source: 'default',
    config: {
      maintrack_adsorb: false,
      material_save_mode: 0,
      video_mute: false,
    },
    keyframes: {
      adjusts: [],
      audios: [],
      effects: [],
      filters: [],
      handwrites: [],
      stickers: [],
      texts: [],
      videos: [],
    },
    keyframe_graph_list: [],
    relationships: [],
    free_render_index_mode_on: false,
    render_index_track_mode_on: false,
    materials,
    tracks,
  }
  // 两个入口共用草稿和素材 ID，按各自的明文格式写平台信息，不采集设备标识。
  function encode(os: 'windows' | 'mac') {
    const platform = {
      app_id: 3704,
      app_source: 'lv',
      app_version: os === 'mac' ? '11.4.0' : '5.9.0',
      os,
    }
    return JSON.stringify({
      ...content,
      new_version: os === 'mac' ? '112.0.0' : '110.0.0',
      platform,
      last_modified_platform: platform,
    })
  }
  const metadata = JSON.stringify({
    draft_id: id,
    draft_name: name,
    draft_fold_path: '',
    draft_root_path: '',
    draft_cover: '',
    draft_is_from_deeplink: 'false',
    draft_is_invisible: false,
    draft_materials: [
      { type: 0, value: [...records.values()].map(({ record }) => record) },
      ...[1, 2, 3, 6, 7, 8].map((type) => ({ type, value: [] })),
    ],
    draft_materials_copied_info: [],
    draft_segment_extra_info: [],
    tm_draft_create: now * 1000,
    tm_draft_modified: now * 1000,
    tm_duration: duration,
  })
  return {
    'draft_content.json': encode('windows'),
    'draft_info.json': encode('mac'),
    'draft_meta_info.json': metadata,
  }
}
