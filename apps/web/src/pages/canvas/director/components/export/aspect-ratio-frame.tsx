type DirectorAspectRatioFrameProps = {
  ratio: number
  hasOrientationWidget?: boolean
}

const maskClassName =
  'bg-[#06080c]/28 backdrop-blur-[20px] backdrop-brightness-[0.78] backdrop-saturate-[0.82]'

export function DirectorAspectRatioFrame({
  ratio,
  hasOrientationWidget,
}: DirectorAspectRatioFrameProps) {
  const frameWidth = `min(100cqw, calc(100cqh * ${ratio}))`
  const frameHeight = `min(100cqh, calc(100cqw / ${ratio}))`

  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-10 grid [--orientation-left:8px] sm:[--orientation-left:66px]"
      style={{
        // The orientation widget is drawn by Three.js in the same canvas as the scene.
        // Keep that rectangle clear of the framing mask and backdrop blur.
        ...(hasOrientationWidget
          ? {
              maskImage: 'linear-gradient(black, black), linear-gradient(black, black)',
              maskSize: '100% 100%, 96px 94px',
              maskPosition: 'center, left var(--orientation-left) bottom 58px',
              maskRepeat: 'no-repeat',
              maskComposite: 'exclude',
            }
          : {}),
        gridTemplateColumns: `1fr ${frameWidth} 1fr`,
        gridTemplateRows: `1fr ${frameHeight} 1fr`,
      }}
    >
      <div className={maskClassName} style={{ gridColumn: '1 / -1' }} />
      <div className={maskClassName} />
      <div
        data-director-aspect-frame="true"
        className="rounded-[18px] border border-contrast/20 shadow-panel"
      />
      <div className={maskClassName} />
      <div className={maskClassName} style={{ gridColumn: '1 / -1' }} />
    </div>
  )
}
