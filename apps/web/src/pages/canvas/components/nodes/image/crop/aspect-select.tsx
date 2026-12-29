import { Ratio } from 'lucide-react'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
import { IMAGE_TOOL_ASPECT_RATIO_OPTIONS } from '@/pages/canvas/editor/image/crop/aspect-ratio'
import type { CropAspectRatio } from '@/pages/canvas/hooks/use-canvas-crop-frame'
export function CropAspectRatioSelect({
  value,
  disabled,
  onChange,
}: {
  value: CropAspectRatio
  disabled?: boolean
  onChange: (value: CropAspectRatio) => void
}) {
  const options = [
    ...IMAGE_TOOL_ASPECT_RATIO_OPTIONS,
    { value: 'free', label: '自由比例' },
  ] as const
  return (
    <Select
      value={value}
      disabled={disabled}
      onValueChange={(id) => onChange(id as CropAspectRatio)}
    >
      <SelectTrigger aria-label="裁剪比例" className="h-8 w-auto min-w-24 border-0">
        <Ratio className="size-3.5" />
        {options.find((o) => o.value === value)?.label}
      </SelectTrigger>
      <SelectContent data-canvas-controls className="z-[155]">
        {options.map((o) => (
          <SelectItem key={o.value} value={o.value} label={o.label}>
            {o.label}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
