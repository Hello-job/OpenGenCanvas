import { measureTrackGaps } from '../timeline/timeline-track-drop'
import type { DragEvent } from 'react'
import { titlePresets, type TitleStyle } from '../../utils/text-preset-styles'
export const textPresetDragType = 'application/x-opengencanvas-text-preset'
export function dropTextPreset(
  event: DragEvent<HTMLElement>,
  zoom: number,
  add: (style: TitleStyle, time: number, track?: string, before?: string) => void,
) {
  if (!event.dataTransfer.types.includes(textPresetDragType)) return
  const target = event.target as Element
  if (
    !target.matches('[data-edit-track-grid]') &&
    !target.closest('[data-edit-track],[data-edit-track-empty]')
  )
    return
  event.preventDefault()
  event.stopPropagation()
  event.dataTransfer.dropEffect = 'copy'
  if (event.type !== 'drop') return
  const id = event.dataTransfer.getData(textPresetDragType)
  const preset = titlePresets.find((item) => item.id === id)
  const timeline = target.closest('[data-edit-timeline]')!
  const { rows, middle, before } = measureTrackGaps(timeline, false)(event.clientY)
  if (preset)
    add(
      { ...preset.style, presetId: id },
      Math.max(0, (event.clientX - rows[0].bounds.left) / zoom),
      middle?.id,
      before,
    )
}
