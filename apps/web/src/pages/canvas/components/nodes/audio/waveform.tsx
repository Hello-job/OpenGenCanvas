export function AudioWaveform({ peaks }: { peaks: number[] }) {
  return (
    <svg
      aria-hidden="true"
      viewBox={`0 0 ${peaks.length * 3} 48`}
      preserveAspectRatio="none"
      className="h-full w-full text-soft"
    >
      {peaks.map((peak, i) => (
        <path
          key={i}
          d={`M${i * 3 + 1} ${24 - peak * 23}v${peak * 46}`}
          stroke="currentColor"
          strokeWidth="1.5"
        />
      ))}
    </svg>
  )
}
