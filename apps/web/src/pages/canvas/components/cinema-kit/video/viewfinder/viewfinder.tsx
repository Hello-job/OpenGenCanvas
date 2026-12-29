import { useState, type ReactNode } from 'react'
import {
  ArrowLeft,
  LayoutGrid,
  Moon,
  Move,
  RotateCcw,
  Sun,
  SwatchBook,
  Video,
  X,
} from 'lucide-react'
import * as Dialog from '@opengencanvas/ui/components/ui/dialog'
import { useTheme } from '@opengencanvas/ui/hooks/use-theme'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type {
  CinemaLook,
  CinemaVideo,
  CinemaLight,
  CinemaPalette,
} from '@/pages/canvas/editor/cinema-look'
import { useReelAudio } from '../playback'
import { LightingPicker, VideoPalettePicker } from '../presets'
import { CameraDials } from './camera-dials'
import { GradeControls, LightControls } from './controls'
import { lightingPresets, lightSettings, type Page } from './looks'
import { Monitor } from './monitor'
import './viewfinder.css'

const panelIcons = { camera: Video, palette: SwatchBook, lighting: Sun }
const more = { camera: m.motionShortcut, palette: m.allColors, lighting: m.allLights }

type Props = {
  page: Page
  video: CinemaVideo
  palette?: CinemaPalette
  update: (patch: CinemaVideo, look?: Omit<CinemaLook, 'video'>) => void
  children: ReactNode
}
export function Viewfinder({ page, video, palette, update, children }: Props) {
  const Icon = panelIcons[page]
  const [expanded, setExpanded] = useState(false)
  const [lightIndex, setLightIndex] = useState(0)
  const [draftLights, setDraftLights] = useState<CinemaLight[]>()
  const [draftPalette, setDraftPalette] = useState<CinemaPalette>()
  const [theme, setTheme] = useState<'dark' | 'light'>()
  const { resolved } = useTheme()
  const scheme = theme ?? resolved
  const dark = scheme === 'dark'
  const audio = useReelAudio()
  const colors = draftPalette ?? palette
  const lights =
    draftLights ?? video.lights ?? (video.lighting && [lightingPresets[video.lighting]])
  const selected = lights?.[lightIndex] ? lightIndex : 0
  function clearDraft() {
    setDraftLights(undefined)
    setDraftPalette(undefined)
  }
  function reset() {
    clearDraft()
    if (page === 'camera') update({ camera: undefined, lens: undefined, aperture: undefined })
    if (page === 'palette') update({}, { palette: undefined })
    if (page === 'lighting') {
      setLightIndex(0)
      update({ lighting: undefined, lights: undefined })
    }
  }
  function changeLights(next: CinemaLight[], commit: boolean) {
    if (!commit) {
      setDraftLights(next)
      return
    }
    setDraftLights(undefined)
    update({ lighting: undefined, lights: next.map(lightSettings) })
  }
  function changePalette(next: CinemaPalette, commit: boolean) {
    if (!commit) {
      setDraftPalette(next)
      return
    }
    setDraftPalette(undefined)
    update({}, { palette: next })
  }
  function goBack() {
    clearDraft()
    setExpanded(false)
  }
  return (
    <div className="vf-studio" style={{ colorScheme: scheme }}>
      <header className="vf-head">
        <Dialog.Title className={expanded ? 'sr-only' : 'vf-title'}>
          <Icon aria-hidden />
          {m[page]}
        </Dialog.Title>
        {expanded && (
          <button type="button" onClick={goBack} aria-label={m.back}>
            <ArrowLeft />
            {more[page]}
          </button>
        )}
        <div className="vf-tools">
          {!expanded && (
            <>
              <button
                type="button"
                onClick={() => setExpanded(true)}
                aria-label={more[page]}
                title={more[page]}
              >
                {page === 'camera' ? <Move /> : <LayoutGrid />}
              </button>
              {audio.buttons(false)}
              <button
                type="button"
                aria-label={dark ? m.lightTheme : m.darkTheme}
                title={dark ? m.lightTheme : m.darkTheme}
                onClick={() => setTheme(dark ? 'light' : 'dark')}
              >
                {dark ? <Sun /> : <Moon />}
              </button>
              <button
                type="button"
                title={m.resetPage(m[page])}
                aria-label={m.resetPage(m[page])}
                onClick={reset}
              >
                <RotateCcw />
              </button>
            </>
          )}
          <Dialog.Close asChild>
            <button type="button" aria-label={m.close(m[page])}>
              <X />
            </button>
          </Dialog.Close>
        </div>
      </header>
      {expanded ? (
        <div className="reel-body vf-expanded">
          {page === 'camera' ? (
            children
          ) : page === 'palette' ? (
            <VideoPalettePicker
              value={palette}
              save={(next) => {
                if (next) changePalette({ ...next, strength: palette?.strength || 100 }, true)
                else reset()
                goBack()
              }}
            />
          ) : (
            <LightingPicker
              video={video}
              save={(lighting, lights) => {
                update({ lighting, lights: lights?.map(lightSettings) })
                setLightIndex(0)
                goBack()
              }}
            />
          )}
        </div>
      ) : (
        <div className="vf-work">
          <Monitor page={page} video={video} palette={colors} lights={lights} />
          {page === 'camera' ? (
            <CameraDials video={video} change={update} tick={audio.tick} />
          ) : page === 'palette' ? (
            <GradeControls value={colors} change={changePalette} cancel={clearDraft} />
          ) : (
            <LightControls
              lights={lights ?? [lightingPresets.Window]}
              selected={selected}
              select={setLightIndex}
              preset={video.lighting}
              change={changeLights}
              cancel={clearDraft}
              choose={(lighting) => {
                setLightIndex(0)
                update({ lighting, lights: undefined })
              }}
            />
          )}
        </div>
      )}
    </div>
  )
}
