import { useState } from 'react'
import { Search } from 'lucide-react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { canvasMessages } from '@/i18n/messages/canvas'
import { directorPropModels } from '../../model-library/prop-models'
import { PropThumbnail } from './prop-thumbnail'
import { useDirectorDeskSessionStore } from '../../store/director-session'

const copy = canvasMessages.directorDesk
const categories = new Map<string, string>([
  ['all', copy.all],
  ['shapes', copy.shapes],
])
for (const model of directorPropModels) {
  if (model.categoryLabel) categories.set(model.category, model.categoryLabel)
}

export function DirectorPropAssetMenu({ onClose }: { onClose: () => void }) {
  const [search, setSearch] = useState('')
  const [category, setCategory] = useState('all')
  const add = useDirectorDeskSessionStore((state) => state.addProp)
  const query = search.trim().toLowerCase()
  const results = directorPropModels.filter(
    (model) =>
      (category === 'all' || model.category === category) &&
      model.label.toLowerCase().includes(query),
  )
  return (
    <>
      <label className="relative shrink-0">
        <Search
          aria-hidden
          className="absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          type="search"
          className="h-9 w-full pl-8"
          aria-label={copy.search}
          placeholder={copy.search}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </label>
      <div
        role="group"
        aria-label={copy.categories}
        className="flex shrink-0 [scrollbar-width:thin] gap-1 overflow-x-auto pb-1"
        onWheel={(event) => {
          if (Math.abs(event.deltaY) > Math.abs(event.deltaX))
            event.currentTarget.scrollLeft += event.deltaY
        }}
      >
        {Array.from(categories, ([id, label]) => (
          <Button
            key={id}
            type="button"
            size="sm"
            variant="ghost"
            aria-pressed={category === id}
            onClick={(e) => {
              setCategory(id)
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest' })
            }}
            className="shrink-0 rounded-control px-2 text-muted-foreground aria-pressed:bg-accent aria-pressed:text-contrast"
          >
            {label}
          </Button>
        ))}
      </div>
      <div
        key={category + query}
        className="grid min-h-0 grid-cols-2 content-start gap-2 overflow-y-auto overscroll-contain p-0.5"
        data-director-props
      >
        {results.map((model) => (
          <Button
            key={model.id}
            type="button"
            variant="ghost"
            title={model.label}
            aria-label={model.label}
            className="h-auto min-w-0 flex-col items-stretch gap-1 rounded-control border border-line bg-field p-1 font-normal hover:bg-accent"
            onClick={() => {
              if (add(model.id)) onClose()
            }}
          >
            <PropThumbnail model={model} />
            <span className="truncate px-1.5 py-1 text-left">{model.label}</span>
          </Button>
        ))}
        {!results.length && (
          <p role="status" className="col-span-2 py-8 text-center text-muted-foreground">
            {copy.empty}
          </p>
        )}
      </div>
    </>
  )
}
