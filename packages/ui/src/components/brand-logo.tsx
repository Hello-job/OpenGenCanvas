import { cn } from '@opengencanvas/ui/lib/utils'

const brand = 'OpenGenCanvas'

export function BrandLogo({
  compact = false,
  className,
  alt = brand,
}: {
  compact?: boolean
  className?: string
  alt?: string
}) {
  const mark = `${import.meta.env.BASE_URL}brand/opengencanvas-mark.svg`
  const style = cn('h-auto shrink-0 light:brightness-0', compact ? 'w-7' : 'w-36', className)
  if (compact) {
    return <img src={mark} width={142} height={108} alt={alt} className={style} />
  }

  return (
    <svg
      viewBox="0 0 876 116"
      role="img"
      aria-label={alt || undefined}
      aria-hidden={!alt}
      className={style}
    >
      <image href={mark} width={142} height={108} y={2} />
      <text
        x={160}
        y={84}
        fill="#fcfcfc"
        fontFamily="Georgia, 'Times New Roman', serif"
        fontWeight={700}
        fontSize={102}
        letterSpacing={-4}
        textLength={710}
        lengthAdjust="spacingAndGlyphs"
      >
        {brand}
      </text>
    </svg>
  )
}
