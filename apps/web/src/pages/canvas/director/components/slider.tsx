import { RangeSlider } from '@/components/ui/beui/range-slider'
import type { RangeSliderProps } from '@/components/ui/beui/range-slider'
export function Slider({
  value,
  onValueChange,
  ...props
}: Omit<RangeSliderProps, 'value' | 'onValueChange'> & {
  value: number[]
  onValueChange: (v: number[]) => void
}) {
  return (
    <RangeSlider
      {...props}
      aria-label={props['aria-label'] ?? '数值'}
      showTicks={false}
      value={value[0]}
      onValueChange={(v) => onValueChange([v])}
    />
  )
}
