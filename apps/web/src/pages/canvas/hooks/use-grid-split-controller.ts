import { useRef, useState } from 'react'
import {
  gridCells,
  uniformBoundaries,
  gridSelectionRange,
} from '@/pages/canvas/editor/image/grid-split/geometry'
export function useGridSplitController(initial?: { rows: number; columns: number }) {
  const anchor = useRef<string | null>(null)
  const stage = useRef<HTMLDivElement>(null)
  const [xs, setXs] = useState(() => (initial ? uniformBoundaries(initial.columns) : [])),
    [ys, setYs] = useState(() => (initial ? uniformBoundaries(initial.rows) : []))
  const [selected, setSelected] = useState(() => new Set<string>())
  const cells = gridCells(xs, ys, 100, 100)
  return {
    configured: xs.length > 1 && ys.length > 1,
    stage,
    xs,
    ys,
    setXs,
    setYs,
    selected,
    cells,
    configure: (rows: number, columns: number) => {
      anchor.current = null
      setXs(uniformBoundaries(columns))
      setYs(uniformBoundaries(rows))
      setSelected(new Set())
    },
    toggle: (id: string, shift = false) => {
      const range = shift && anchor.current ? gridSelectionRange(anchor.current, id) : null
      anchor.current = id
      setSelected((old) => {
        const next = new Set(old)
        if (range) for (const cell of range) next.add(cell)
        else if (next.has(id)) next.delete(id)
        else next.add(id)
        return next
      })
    },
    toggleAll: () =>
      setSelected(
        selected.size === cells.length ? new Set() : new Set(cells.map((cell) => cell.id)),
      ),
  }
}
