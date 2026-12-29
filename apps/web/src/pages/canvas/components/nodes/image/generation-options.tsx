import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
} from '@opengencanvas/ui/components/ui/beui/select'
export function ImageGenerationOptions({
  resolution,
  resolutions,
  count,
  counts,
  disabled,
  countSuffix = '张',
  onResolutionChange,
  onCountChange,
}: {
  resolution: string
  resolutions: string[]
  count: number
  counts: number[]
  countSuffix?: string
  disabled: boolean
  onResolutionChange: (v: string) => void
  onCountChange: (n: number) => void
}) {
  return (
    <div className="flex items-center gap-2">
      {resolutions.length > 0 && (
        <Select value={resolution} disabled={disabled} onValueChange={onResolutionChange}>
          <SelectTrigger aria-label="分辨率" className="h-8 w-auto border-0 bg-transparent px-2">
            {resolution}
          </SelectTrigger>
          <SelectContent data-canvas-controls className="z-[155]">
            {resolutions.map((v) => (
              <SelectItem key={v} value={v} label={v}>
                {v}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
      {counts.length > 0 && (
        <Select
          value={String(count)}
          disabled={disabled || counts.length < 2}
          onValueChange={(v) => onCountChange(Number(v))}
        >
          <SelectTrigger aria-label="生成张数" className="h-8 w-auto border-0 bg-transparent px-2">
            {count}
            {countSuffix}
          </SelectTrigger>
          <SelectContent data-canvas-controls className="z-[155]">
            {counts.map((v) => (
              <SelectItem key={v} value={String(v)} label={v + countSuffix}>
                {v}
                {countSuffix}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )}
    </div>
  )
}
