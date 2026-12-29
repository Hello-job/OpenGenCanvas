import type { CinemaVideo } from '@/pages/canvas/editor/cinema-look'

const needleAngles = { 'Single shot': -31, Calm: -14, Dynamic: 5, Chaotic: 43 }
export const irisAngles = { Modern: 44, '35mm Film': 22, '8mm Film': 84, 'DV Camcorder': -26 }

export function PaceMeter({ pace }: { pace: NonNullable<CinemaVideo['pace']> }) {
  return (
    <svg viewBox="0 0 24 24" className="size-full" aria-hidden>
      <circle cx="12" cy="12" r="12" fill="#f8efd8" />
      <path d="M2 11Q12 1 22 11" stroke="#5c5341" strokeWidth=".7" fill="none" />
      <path d="M2 8L4 10M5 5L6.5 7.5M8 4L9 6.5M12 2V6M16 4L15 6.5" stroke="#312b20" />
      <path d="M19 5L17.5 7.5M22 8L20 10" stroke="#c63320" />
      <path
        d="M12 19V3.5"
        stroke="#cd2612"
        strokeWidth="1.5"
        strokeLinecap="round"
        className="origin-[12px_19px] motion-safe:transition-transform motion-safe:duration-300"
        style={{ transform: `rotate(${needleAngles[pace]}deg)` }}
      />
      <circle cx="12" cy="19" r="2.5" fill="#242424" />
    </svg>
  )
}
