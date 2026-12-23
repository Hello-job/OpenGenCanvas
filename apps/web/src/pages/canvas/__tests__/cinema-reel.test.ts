import { describe, expect, it, vi } from 'vitest'
import {
  eraDistance,
  eraTarget,
  eraTick,
  eraWheelDelta,
} from '../components/cinema-kit/video/era-ruler'
import { createTickPlayer, tickDynamics, tickFile } from '../components/cinema-kit/video/tick-audio'
import { wrap, wheelTravel } from '../components/cinema-kit/video/reel'
import {
  featured,
  lightingPresets,
  lightStyle,
  optics,
  paletteStyle,
  lightSettings,
  scenes,
} from '../components/cinema-kit/video/viewfinder/looks'
import { videoDirections } from '@/constants/cinema-kit'
import { clip, poster, previews, videoPalettes } from '../components/cinema-kit/video/previews'
import { videoCinemaMessages } from '@/i18n/messages/video-cinema'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

describe('cinema reels', () => {
  it('tracks the dominant wheel axis and projects drag momentum only on release', () => {
    expect(eraWheelDelta(0.25, -2.5)).toBe(-3.75)
    expect(eraWheelDelta(112, 1)).toBe(168)
    expect(eraTarget(83)).toBe(0)
    expect(eraTarget(84)).toBe(1)
    expect(eraTarget(50, 1500)).toBe(2)
    expect(eraTarget(-50, -1500)).toBe(-2)
    expect(eraDistance(5, 6)).toBe(-1)
    expect(eraDistance(-5.5, 6)).toBe(0.5)
  })
  it('uses ten ticks per era and the same sound curve in both directions', () => {
    expect(eraTick(8.39)).toBe(0)
    expect(eraTick(8.4)).toBe(1)
    expect(eraTick(-168)).toBe(-10)
    expect(tickDynamics(0)).toEqual({ rate: 0.85, gain: 0.15 })
    expect(tickDynamics(-1500)).toEqual({ rate: 1.175, gain: 0.35 })
    expect(tickDynamics(6000)).toEqual({ rate: 1.5, gain: 0.55 })
    const audio = readFileSync(resolve('public', tickFile.slice(1)))
    expect(createHash('sha256').update(audio).digest('hex')).toBe(
      '05f0aee1af98572eff7d40523997fbcd1f62be516f72fd958f40a8143edc8cb4',
    )
  })
  it('plays just the first 50 ms, rate limits ticks, and closes the audio device', async () => {
    const close = vi.fn<() => Promise<void>>(async () => {})
    const source = {
      start: vi.fn<AudioBufferSourceNode['start']>(),
      connect: () => {},
      playbackRate: { value: 0 },
    }
    const volume = { gain: { value: 0 }, connect: () => {} }
    vi.stubGlobal(
      'AudioContext',
      class {
        decodeAudioData = async () => ({})
        createBufferSource = () => source
        createGain = () => volume
        close = close
      },
    )
    vi.stubGlobal(
      'fetch',
      vi.fn<typeof fetch>(async () => new Response(new ArrayBuffer(1))),
    )
    let now = 100
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => now)
    const player = createTickPlayer()
    try {
      await player.prime()
      expect(fetch).toHaveBeenCalledWith(tickFile)
      player.play(3000)
      now += 19
      player.play(0)
      expect(source.start).toHaveBeenCalledTimes(1)
      expect(source.start).toHaveBeenCalledWith(0, 0, 0.05)
      expect(source.playbackRate.value).toBe(1.5)
      expect(volume.gain.value).toBe(0.55)
      now += 1
      player.play(0)
      expect(source.start).toHaveBeenCalledTimes(2)
    } finally {
      player.dispose()
      clock.mockRestore()
      vi.unstubAllGlobals()
    }
    expect(close).toHaveBeenCalledOnce()
  })
  it('wraps the era scale in either direction including the automatic slot', () => {
    const scale = [undefined, ...Object.keys(videoDirections.era)]
    expect(scale[wrap(-1, scale.length)]).toBe('2020s')
    expect(scale[wrap(6, scale.length)]).toBeUndefined()
    expect(scale[wrap(13, scale.length)]).toBe('1960s')
    expect(scale[wrap(-9, scale.length)]).toBe('1990s')
  })
  it('keeps fractional trackpad motion, handles line deltas and caps very large jumps', () => {
    expect(wheelTravel(0, 100, 0)).toBe(1)
    expect(wheelTravel(-35, 2, 0)).toBe(-0.35)
    expect(wheelTravel(0, -3, 1)).toBe(-1)
    expect(wheelTravel(0, 1, 2)).toBe(1)
    expect(wheelTravel(2000, 0, 0)).toBe(3)
  })
  it('backs all film, lighting, camera, motion and palette choices with local media', () => {
    const paths = Object.values(previews).map(poster)
    for (const group of ['genre', 'era', 'pace', 'lighting'] as const) {
      for (const key of Object.keys(videoDirections[group]))
        paths.push(clip(previews[key as keyof typeof previews]))
    }
    for (const name of ['general', 'era-auto', 'pace-auto', 'light-auto'])
      paths.push(clip(name), poster(name))
    for (const name of Object.keys(videoCinemaMessages.motions))
      paths.push(clip('motion/' + name.toLowerCase().replaceAll(' ', '-')))
    paths.push(...videoPalettes.map((p) => p.cover))
    paths.push(...scenes.map((name) => poster('palette/' + name)))
    expect(paths.filter((path) => !existsSync(resolve('public', path.slice(1))))).toEqual([])
  })
})

describe('cinema viewfinder', () => {
  it('ignores legacy light placement and only saves color, brightness and diffusion', () => {
    const light = lightingPresets.Window
    const legacy = { ...light, direction: 'left' as const, x: 10, y: 50 }
    expect(lightStyle(legacy)).toEqual(lightStyle(light))
    expect(lightSettings(legacy)).toEqual(light)
    for (const preset of Object.values(lightingPresets)) {
      expect(Object.keys(preset).sort()).toEqual(['brightness', 'color', 'diffusion'])
    }
  })
  it('previews all featured looks and preserves neutral optics at zero strength', () => {
    expect(featured.map((p) => p.name)).toEqual(Object.keys(videoCinemaMessages.paletteLabels))
    expect(Object.keys(lightingPresets).sort()).toEqual(
      Object.keys(videoDirections.lighting).sort(),
    )
    const camera = { camera: '35mm Film', aperture: 'f/1.4 Wide Open' } as const
    expect(optics(camera).blur).toBeGreaterThan(optics({}).blur)
    for (const preset of featured) {
      const disabled = { ...preset, strength: 0 }
      expect(paletteStyle(disabled).opacity).toBe(0)
      expect(optics(camera, disabled)).toEqual(optics(camera))
      expect(optics(camera, preset).filter).not.toBe(optics(camera).filter)
      expect(paletteStyle({ ...preset, strength: 50 }).opacity).toBe(
        paletteStyle(preset).opacity / 2,
      )
    }
    expect(paletteStyle({ name: '单色', colors: ['#ffeedd'] }).background).toContain(
      '#ffeedd,#ffeedd',
    )
  })
})
