import { Star } from 'lucide-react'
import { useStore } from 'zustand'
import { PersistenceContext, useCanvasEditor } from '../../context'
import { useContext, useState, type ReactNode } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cn } from '@opengencanvas/ui/lib/utils'
import { videoGuidanceMessages as g } from '@/i18n/messages/video-guidance'
import { catalog, type Choice, type Category } from './guidance'
import { PreviewVideo } from './playback'

const guides: Record<string, [string, number, number]> = {
  center: ['M80 0V90M0 45H160', 80, 45],
  thirds: ['M53 0V90M107 0V90M0 30H160M0 60H160', 53, 30],
  frame: ['M28 12H132V78H28Z', 90, 50],
  diagonal: ['M0 90L160 0M0 74L130 0', 102, 32],
  depth: ['M0 0L78 42L160 0M0 90L78 42L160 90', 78, 42],
  space: ['M0 70H160', 125, 62],
}
export function GuideIcon({ id, dial = false }: { id: string; dial?: boolean }) {
  const [lines, x, y] = guides[id]
  if (dial) {
    return (
      <svg viewBox="0 0 160 90" preserveAspectRatio="none" className="size-full" aria-hidden>
        <path d={lines} stroke="#fffa" vectorEffect="non-scaling-stroke" fill="none" />
        <ellipse cx={x} cy={y} rx="14" ry="8" fill="#ff982f" stroke="#411b00" strokeWidth="2" />
      </svg>
    )
  }
  return (
    <svg viewBox="0 0 160 90" className="size-full bg-[#372d55]" aria-hidden>
      <path d="M0 45L24 22L58 54L95 29L160 50V90H0Z" fill="#645284" />
      <path d="M0 60L42 45L118 68L160 47V90H0Z" fill="#211630" />
      <path d={lines} stroke="#f0daff" strokeOpacity=".65" fill="none" />
      <circle cx={x} cy={y} r="7" fill="#fff3c6" />
    </svg>
  )
}

function readFavorites(key: string): string[] {
  try {
    const rows: unknown = JSON.parse(localStorage.getItem(key) ?? '[]')
    return Array.isArray(rows) ? rows.filter((id): id is string => typeof id === 'string') : []
  } catch {
    return []
  }
}

export function GuidancePicker({
  kind,
  current,
  onChange,
  children,
}: {
  kind: Category
  current?: string
  onChange: (id?: string) => void
  children?: ReactNode
}) {
  const user = useContext(PersistenceContext)?.userId
  const scope = useStore(useCanvasEditor().session, (s) => s.scopeId)
  const key = 'opengencanvas.video.favorites.' + JSON.stringify([user, scope, kind])
  const [favorites, setFavorites] = useState(() => readFavorites(key))
  const [onlyFavorites, setOnlyFavorites] = useState(false)
  const [query, setQuery] = useState('')
  const all: Choice[] = catalog[kind]
  const options = all.filter(
    (c) =>
      (!onlyFavorites || favorites.includes(c.id)) &&
      (c.name + ' ' + c.id).toLowerCase().includes(query.trim().toLowerCase()),
  )
  function toggle(id: string) {
    const next = favorites.includes(id) ? favorites.filter((f) => f !== id) : [...favorites, id]
    setFavorites(next)
    try {
      localStorage.setItem(key, JSON.stringify(next))
    } catch {
      /* Storage is optional. */
    }
  }
  return (
    <>
      <div className="flex gap-2">
        <input
          type="search"
          className="min-w-0 flex-1 rounded-control bg-field px-3 text-sm"
          placeholder={g.search(g.titles[kind])}
          aria-label={g.search(g.titles[kind])}
          value={query}
          onChange={(e) => setQuery(e.currentTarget.value)}
        />
        {[false, true].map((fav) => (
          <Button
            key={String(fav)}
            variant={fav === onlyFavorites ? 'secondary' : 'ghost'}
            aria-pressed={fav === onlyFavorites}
            onClick={() => setOnlyFavorites(fav)}
          >
            {fav ? g.favorites : g.all}
          </Button>
        ))}
      </div>
      <div className="grid min-h-0 grid-cols-2 gap-3 overflow-y-auto overscroll-contain p-1 sm:grid-cols-3">
        {options.map(({ id, name, text, cover, file, colors }) => {
          const starred = favorites.includes(id)
          return (
            <div className="relative" key={id}>
              <button
                type="button"
                className="block w-full overflow-hidden rounded-control bg-field text-left hover:bg-surface-hover aria-pressed:ring-2 aria-pressed:ring-foreground"
                title={text ?? name}
                aria-label={name}
                aria-pressed={current === id}
                onClick={() => onChange(id)}
              >
                <span className="relative block aspect-video overflow-hidden">
                  {file ? (
                    <PreviewVideo file={file} />
                  ) : cover ? (
                    <img className="size-full object-cover" loading="lazy" src={cover} alt="" />
                  ) : (
                    <GuideIcon id={id} />
                  )}
                  {colors && (
                    <span className="absolute inset-x-0 bottom-0 flex h-5">
                      {colors.map((color, i) => (
                        <span key={i} className="flex-1" style={{ backgroundColor: color }} />
                      ))}
                    </span>
                  )}
                </span>
                <span className="block truncate p-2">{name}</span>
              </button>
              <button
                type="button"
                aria-pressed={starred}
                aria-label={starred ? g.unfavorite(name) : g.favorite(name)}
                className={cn(
                  'absolute top-1 right-1 rounded-control bg-black/65 p-2 text-white hover:bg-black/85',
                  starred && 'text-yellow-300',
                )}
                onClick={() => toggle(id)}
              >
                <Star size={14} fill={starred ? 'currentColor' : 'none'} />
              </button>
            </div>
          )
        })}
        {!options.length && (
          <p className="col-span-full py-8 text-center text-soft">
            {onlyFavorites && !favorites.length ? g.noFavorites : g.noMatches}
          </p>
        )}
      </div>
      <footer className="flex flex-wrap items-center gap-2">
        {children}
        {kind === 'composition' && <span className="text-xs text-soft">{g.compositionHint}</span>}
        <Button
          variant="secondary"
          className="ml-auto"
          disabled={!current}
          onClick={() => onChange()}
        >
          {g.clear}
        </Button>
      </footer>
    </>
  )
}
