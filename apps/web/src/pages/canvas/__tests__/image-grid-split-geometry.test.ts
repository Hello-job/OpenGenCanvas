import { expect, it } from 'vitest'
import { gridSelectionRange } from '@/pages/canvas/editor/image/grid-split/geometry'

it('selects a rectangular region in either direction for Shift selection', () => {
  expect(gridSelectionRange('1-2', '3-3')).toEqual(['1-2', '1-3', '2-2', '2-3', '3-2', '3-3'])
  expect(gridSelectionRange('3-3', '1-2')).toEqual(gridSelectionRange('1-2', '3-3'))
})
