import { useState } from 'react'
import type { FormEvent } from 'react'

import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { DropdownMenuSubContent } from '@/components/ui/dropdown-menu'
import { Input } from '@opengencanvas/ui/components/ui/input'
import { useDirectorDeskSessionStore } from '@/pages/canvas/director/store/director-session'
import {
  DEFAULT_DIRECTOR_CROWD_COLUMNS,
  DEFAULT_DIRECTOR_CROWD_ROWS,
  DEFAULT_DIRECTOR_CROWD_SPACING,
  MAX_DIRECTOR_CROWD_GRID_SIZE,
  MAX_DIRECTOR_CROWD_SPACING,
  MIN_DIRECTOR_CROWD_GRID_SIZE,
  MIN_DIRECTOR_CROWD_SPACING,
  normalizeDirectorCharacterCrowdInput,
} from '@/pages/canvas/director/utils/character-crowd'

type DirectorCharacterCrowdMenuContentProps = {
  onCancel: () => void
  onAdded: () => void
}

export function DirectorCharacterCrowdMenuContent({
  onCancel,
  onAdded,
}: DirectorCharacterCrowdMenuContentProps) {
  return (
    <DropdownMenuSubContent
      onKeyDown={(event) => {
        if (event.key !== 'Escape') event.stopPropagation()
      }}
      alignOffset={-8}
      aria-label="添加群众阵列"
      className="w-[260px] p-4"
    >
      <DirectorCrowdForm onCancel={onCancel} onAdded={onAdded} />
    </DropdownMenuSubContent>
  )
}

export function DirectorCrowdForm({ onCancel, onAdded }: DirectorCharacterCrowdMenuContentProps) {
  const [rows, setRows] = useState(String(DEFAULT_DIRECTOR_CROWD_ROWS))
  const [columns, setColumns] = useState(String(DEFAULT_DIRECTOR_CROWD_COLUMNS))
  const [spacing, setSpacing] = useState(String(DEFAULT_DIRECTOR_CROWD_SPACING))
  const addCharacterCrowd = useDirectorDeskSessionStore((state) => state.addCharacterCrowd)
  const normalizedInput = normalizeDirectorCharacterCrowdInput({
    rows: Number(rows),
    columns: Number(columns),
    spacing: Number(spacing),
  })
  const total = normalizedInput.rows * normalizedInput.columns

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setRows(String(normalizedInput.rows))
    setColumns(String(normalizedInput.columns))
    setSpacing(String(normalizedInput.spacing))
    addCharacterCrowd(normalizedInput)
    onAdded()
  }

  return (
    <form onSubmit={handleSubmit}>
      <header className="flex items-center justify-between gap-4">
        <h2 className="text-sm font-semibold text-contrast">添加群众阵列</h2>
        <span className="text-sm text-contrast/48 light:text-muted-foreground">共{total}人</span>
      </header>

      <div className="mt-4 grid grid-cols-[1fr_auto_1fr] items-end gap-2">
        <label className="space-y-2 text-sm text-contrast/55 light:text-muted-foreground">
          <span>行数</span>
          <Input
            aria-label="群众行数"
            inputMode="numeric"
            max={MAX_DIRECTOR_CROWD_GRID_SIZE}
            min={MIN_DIRECTOR_CROWD_GRID_SIZE}
            type="number"
            value={rows}
            onChange={(event) => setRows(event.currentTarget.value)}
          />
        </label>
        <span
          className="pb-2 text-sm text-contrast/48 light:text-muted-foreground"
          aria-hidden="true"
        >
          ×
        </span>
        <label className="space-y-2 text-sm text-contrast/55 light:text-muted-foreground">
          <span>列数</span>
          <Input
            aria-label="群众列数"
            inputMode="numeric"
            max={MAX_DIRECTOR_CROWD_GRID_SIZE}
            min={MIN_DIRECTOR_CROWD_GRID_SIZE}
            type="number"
            value={columns}
            onChange={(event) => setColumns(event.currentTarget.value)}
          />
        </label>
        <label className="col-span-3 space-y-2 text-sm text-contrast/55 light:text-muted-foreground">
          <span>间距</span>
          <Input
            aria-label="群众间距"
            inputMode="decimal"
            max={MAX_DIRECTOR_CROWD_SPACING}
            min={MIN_DIRECTOR_CROWD_SPACING}
            step="0.1"
            type="number"
            value={spacing}
            onChange={(event) => setSpacing(event.currentTarget.value)}
          />
        </label>
      </div>

      <footer className="mt-4 grid grid-cols-2 gap-3">
        <Button type="button" variant="outline" onClick={onCancel}>
          取消
        </Button>
        <Button
          aria-label="添加群众"
          className="bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-active"
          type="submit"
        >
          添加
        </Button>
      </footer>
    </form>
  )
}
