import { PanelsTopLeft } from 'lucide-react'

export function RatioSymbol({ value }: { value: string }) {
  const [w, h] = value.split(':').map(Number)
  if (!Number.isFinite(w) || !Number.isFinite(h) || w <= 0 || h <= 0)
    return <PanelsTopLeft aria-hidden="true" className="size-3.5 shrink-0" />
  return (
    <span className="grid size-3.5 shrink-0 place-items-center" aria-hidden="true">
      <i
        className="inline-block rounded-[2px] border border-current"
        aria-hidden="true"
        style={{ width: 14 * Math.min(1, w / h), height: 14 * Math.min(1, h / w) }}
      />
    </span>
  )
}
