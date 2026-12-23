export const scriptRowColors = [
  {
    value: '#f87171',
    label: '红色',
    swatch: 'bg-red-400',
    row: 'border-l-2 border-l-red-400/60 bg-red-400/5',
  },
  {
    value: '#fbbf24',
    label: '黄色',
    swatch: 'bg-amber-400',
    row: 'border-l-2 border-l-amber-400/60 bg-amber-400/5',
  },
  {
    value: '#34d399',
    label: '绿色',
    swatch: 'bg-emerald-400',
    row: 'border-l-2 border-l-emerald-400/60 bg-emerald-400/5',
  },
  {
    value: '#38bdf8',
    label: '蓝色',
    swatch: 'bg-sky-400',
    row: 'border-l-2 border-l-sky-400/60 bg-sky-400/5',
  },
  {
    value: '#a3a3a3',
    label: '灰色',
    swatch: 'bg-neutral-400',
    row: 'border-l-2 border-l-neutral-400/60 bg-neutral-400/5',
  },
] as const

export const scriptFieldClass =
  'min-h-8 w-full rounded-md border border-transparent bg-transparent px-2 py-1 text-sm text-foreground placeholder:text-muted-foreground focus:border-contrast/20 focus:outline-none disabled:opacity-60'
