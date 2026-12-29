import { useState } from 'react'
import { ArrowDownAZ, Check, Plus, Search } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { cn } from '@opengencanvas/ui/lib/utils'
import { cinemaPalettes, videoDirections } from '@/constants/cinema-kit'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { CinemaPalette, CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { PalettePicker } from '../palette-picker'
import { LightEditor } from './light-editor'
import { PreviewVideo } from './playback'
import { previews, videoPalettes } from './previews'
import { lightingPresets, matchesPalette } from './viewfinder/looks'

type Preset = {
  name: string
  movie?: string
  cover?: string
  colors?: string[]
  selected: boolean
  apply: () => void
}

function Presets({
  add,
  create,
  items,
  palette = false,
}: {
  add: string
  create: () => void
  items: Preset[]
  palette?: boolean
}) {
  const [search, setSearch] = useState('')
  const [expanded, setExpanded] = useState(false)
  const section = palette ? 'palette' : 'lighting'
  const [sort, setSort] = useState(false)
  const query = search.trim().toLowerCase()
  const visible = items.filter((item) => item.name.toLowerCase().includes(query))
  if (sort) visible.sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'))
  return (
    <>
      <div className="flex items-center justify-end gap-1 pr-4 text-muted-foreground">
        <div className="reel-intro mr-auto min-w-0 text-foreground">
          <div>{m.sectionTitle[section]}</div>
          <p className="truncate">{m.hint[section]}</p>
        </div>
        <Button
          size="sm"
          variant={sort ? 'secondary' : 'ghost'}
          aria-label={m.sort}
          title={m.sort}
          aria-pressed={sort}
          onClick={() => setSort(!sort)}
        >
          <ArrowDownAZ className="size-3.5" />
          <span className="hidden sm:inline">{m.sortBy}</span>
        </Button>
        {!expanded ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={m.search}
            onClick={() => setExpanded(true)}
          >
            <Search size={14} />
          </Button>
        ) : (
          <label className="relative w-28 min-w-0 sm:w-40">
            <Search
              className="absolute top-1/2 left-3 size-3.5 -translate-y-1/2 text-muted-foreground"
              aria-hidden
            />
            <Input
              type="search"
              ref={(input) => {
                if (input && !search) input.focus()
              }}
              onBlur={() => {
                if (!search) setExpanded(false)
              }}
              aria-label={m.search}
              placeholder={m.search}
              className="h-8 pl-9"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
        )}
      </div>
      <div
        className={cn(
          'reel-presets -mt-1 grid min-h-0 grid-cols-2 content-start gap-y-3 overflow-y-auto overscroll-contain px-4 pt-1 pb-6',
          palette ? 'gap-x-3 sm:grid-cols-4' : 'gap-x-5 px-5 sm:grid-cols-3',
        )}
      >
        {!query && (
          <Button
            variant="ghost"
            className="h-auto min-w-0 flex-col gap-1 p-0 text-foreground"
            onClick={create}
          >
            <span className="grid aspect-video w-full place-items-center rounded-content border border-border bg-secondary">
              <span className="grid size-8 place-items-center rounded-full bg-secondary">
                <Plus className="size-3.5" />
              </span>
            </span>
            {add}
          </Button>
        )}
        {!visible.length && (
          <span className="col-span-full py-8 text-center text-muted-foreground">{m.empty}</span>
        )}
        {visible.map(({ name, colors, cover, movie, selected, apply }) => (
          <Button
            key={name + colors?.join()}
            title={name}
            aria-pressed={selected}
            variant="ghost"
            className="h-auto min-w-0 flex-col gap-1 p-0 text-foreground"
            onClick={apply}
          >
            <span className="relative flex aspect-video w-full flex-col overflow-hidden rounded-content border border-border bg-field hover:border-border-strong">
              <span
                className="relative isolate min-h-0 flex-1"
                style={{ backgroundColor: colors?.[0] }}
              >
                {movie ? (
                  <PreviewVideo file={movie} />
                ) : (
                  <img
                    alt=""
                    loading="lazy"
                    src={cover ?? '/tool-examples/landscape-low-resolution.webp'}
                    className={cn('size-full object-cover', !cover && 'mix-blend-luminosity')}
                  />
                )}
              </span>
              {colors && (
                <span className="flex h-1/5 w-full">
                  {colors.map((color, i) => (
                    <span key={i} style={{ backgroundColor: color }} className="flex-1" />
                  ))}
                </span>
              )}
              {selected && (
                <span className="absolute top-1/2 left-1/2 grid size-6 -translate-1/2 place-items-center rounded-full bg-primary text-primary-foreground shadow-control">
                  <Check className="size-3.5" />
                </span>
              )}
            </span>
            <span className="max-w-full truncate">{name}</span>
          </Button>
        ))}
      </div>
    </>
  )
}

export function VideoPalettePicker({
  value,
  save,
}: {
  value?: CinemaPalette
  save: (next?: CinemaPalette) => void
}) {
  const [custom, setCustom] = useState(false)
  if (custom) return <PalettePicker value={value} save={save} onBack={() => setCustom(false)} />
  const options: (CinemaPalette & { cover?: string })[] = [...videoPalettes, ...cinemaPalettes]
  const matches = (p: CinemaPalette) => matchesPalette(value, p)
  if (value && !options.some(matches)) options.unshift(value)
  return (
    <Presets
      palette
      add={m.newPalette}
      create={() => setCustom(true)}
      items={options.map((p) => ({
        ...p,
        selected: matches(p),
        apply: () => save({ name: p.name, colors: p.colors }),
      }))}
    />
  )
}

export function LightingPicker({
  video,
  save,
}: {
  video: CinemaVideo
  save: (preset?: CinemaVideo['lighting'], lights?: CinemaVideo['lights']) => void
}) {
  const [custom, setCustom] = useState(false)
  if (custom)
    return (
      <LightEditor
        initial={video.lights ?? (video.lighting ? [lightingPresets[video.lighting]] : undefined)}
        back={() => setCustom(false)}
        apply={(lights) => save(undefined, lights)}
      />
    )
  const names = Object.keys(videoDirections.lighting) as NonNullable<CinemaVideo['lighting']>[]
  return (
    <Presets
      add={video.lights ? m.custom : m.newLight}
      create={() => setCustom(true)}
      items={[
        {
          name: m.automatic,
          movie: 'light-auto',
          selected: !video.lighting && !video.lights,
          apply: () => save(),
        },
        ...names.map((name) => ({
          name,
          movie: previews[name],
          selected: video.lighting === name,
          apply: () => save(name),
        })),
      ]}
    />
  )
}
