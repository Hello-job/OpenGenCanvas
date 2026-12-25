import { clipDuration } from '@/components/video-editor/utils/timeline'
import type { ClipTransition, MediaClip } from '@/components/video-editor/types'

export function needsFlashMask(clips: MediaClip[], index: number) {
  return clips[index].transition?.kind === 'white' || clips[index + 1]?.transition?.kind === 'white'
}

// xfade 的 P 从 1 递减到 0。自定义曲线与预览的 smoothstep 保持一致。
function transitionFilter(kind: ClipTransition['kind'], rgba: boolean) {
  const smooth0 = 'ld(0)*ld(0)*(3-2*ld(0))'
  if (kind === 'black' || kind === 'white') {
    // 预乘 RGB 下闪白亮度取各像素的透明度。普通主轨的 YUV 黑色按视频范围计算。
    const tint = (input: string) => {
      if (!rgba) return 'if(eq(PLANE,0),16,128)'
      return kind === 'white' ? `${input}3(X,Y)` : '0'
    }
    const smooth1 = 'ld(1)*ld(1)*(3-2*ld(1))'
    const color = `lerp(lerp(${tint('a')},A,${smooth0}),lerp(${tint('b')},B,${smooth1}),1-P)`
    const value = rgba ? `if(eq(PLANE,3),lerp(A,B,1-P),${color})` : color
    return `custom:expr='st(0,clip(1-(1-P)/0.2,0,1));st(1,clip((1-P)/0.8,0,1));${value}'`
  }
  if (kind.startsWith('wind')) {
    const horizontal = kind === 'windleft' || kind === 'windright'
    const reverse = kind === 'windleft' || kind === 'windup'
    const axis = horizontal ? '(X+0.5)/W' : '(Y+0.5)/H'
    const edge = reverse ? `1-${axis}` : axis
    const row = horizontal ? 'H-1-Y' : 'X'
    const noise = `mod(sin((${row})*12.9898)*43758.5453,1)`
    return `custom:expr='st(0,clip(6*(1-P)-4*(${edge})-${noise},0,1));lerp(A,B,${smooth0})'`
  }
  return kind === 'dissolve' ? 'fade' : kind
}

// 主轨使用归一化视频，叠加轨使用保留透明度的完整画幅。两者共用补帧和转场时钟。
export function appendTransitionChain(
  filters: string[],
  sources: { clip: MediaClip; input: string }[],
  frameRate: number,
  mode: 'main' | 'hidden' | 'overlay',
) {
  const frameAt = (time: number) => Math.ceil(time * frameRate - 1e-7)
  const clock = `setpts=round(N*1000000/${frameRate})`
  const overlay = mode === 'overlay'
  const rgba =
    overlay || (mode !== 'hidden' && sources.some(({ clip }) => clip.transition?.kind === 'white'))
  const prefix = overlay ? sources[0].input : ''
  const origin = overlay ? frameAt(sources[0].clip.start) : 0
  let video = `${prefix}v0`
  for (const [n, { clip, input }] of sources.entries()) {
    const duration = clipDuration(clip)
    const cut = clip.start
    const tr = clip.transition
    const offset = cut - (tr?.duration ?? 0) / 2
    const tail = (sources[n + 1]?.clip.transition?.duration ?? 0) / 2
    // 先按绝对帧边界裁剪，再向切点两侧补首尾帧。奇数帧转场不能两边分别四舍五入。
    const frames = frameAt(cut + duration) - frameAt(cut)
    const held = frameAt(cut) - frameAt(offset)
    const padded = frameAt(cut + duration + tail) - frameAt(offset)
    // 主轨空隙用黑帧补齐。按两端的绝对帧号相减，避免多段空隙累积取整误差。
    const gap = !overlay && clip.gapBefore ? frameAt(cut) - frameAt(cut - clip.gapBefore) : 0
    const pad = gap > 0 ? `tpad=start=${gap}:color=black,` : ''
    const format = rgba ? 'gbrap' : 'yuv444p'
    filters.push(
      `[${input}]fps=${frameRate},settb=AVTB,trim=end_frame=${frames},tpad=start_mode=clone:start=${held}:stop_mode=clone:stop=-1,trim=end_frame=${padded},${pad}${clock},format=${format}[${prefix}v${n}]`,
    )
    if (n === 0) continue
    let join = 'concat=n=2:v=1:a=0'
    if (tr) {
      const effect = mode === 'hidden' ? 'fade' : transitionFilter(tr.kind, rgba)
      join = `xfade=transition=${effect}:duration=${tr.duration}:offset=${(offset - origin / frameRate).toFixed(6)}`
    }
    filters.push(`[${video}][${prefix}v${n}]${join},${clock}[${prefix}mixv${n}]`)
    video = `${prefix}mixv${n}`
  }
  if (!overlay) return video
  filters.push(`[${video}]settb=1/${frameRate},setpts=N+${origin}[${prefix}timed]`)
  return `${prefix}timed`
}

// 混合硬切和转场时统一合成，避免按组重新编码 AAC 后拼接引入首帧延迟。
export async function composeTransitions(
  videos: MediaClip[],
  hidden: boolean,
  exec: (args: string[]) => Promise<void>,
  frameRate: number,
) {
  const inputs: string[] = []
  const filters: string[] = []
  const audio: string[] = []
  for (const [n, clip] of videos.entries()) {
    inputs.push('-i', `part-${n}.mp4`)
    const delay = clip.gapBefore ? `,adelay=${Math.round(48000 * clip.gapBefore)}S:all=1` : ''
    filters.push(
      `[${n}:a]apad,atrim=duration=${clipDuration(clip)}${delay},asetpts=PTS-STARTPTS[a${n}]`,
    )
    audio.push(`[a${n}]`)
  }
  const sources = videos.map((clip, n) => {
    if (hidden || !needsFlashMask(videos, n)) return { clip, input: `${n}:v` }
    filters.push(
      `[${n}:v:1]format=gray[mask${n}]`,
      `[${n}:v:0][mask${n}]alphamerge,format=gbrap[masked${n}]`,
    )
    return { clip, input: `masked${n}` }
  })
  const video = appendTransitionChain(filters, sources, frameRate, hidden ? 'hidden' : 'main')
  // 只有画面需要补帧，原声按原切点拼接，避免后续音轨和字幕提前。
  filters.push(`${audio.join('')}concat=n=${audio.length}:v=0:a=1[sound]`)
  await exec([
    ...inputs,
    '-filter_complex',
    filters.join(';'),
    '-map',
    `[${video}]`,
    '-map',
    '[sound]',
    '-c:v',
    'libx264',
    '-preset',
    'ultrafast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-c:a',
    'aac',
    '-ar',
    '48000',
    '-ac',
    '2',
    'base.mp4',
  ])
}
