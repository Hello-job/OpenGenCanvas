import { useId } from 'react'
import { GradientFloorLayers } from '@/components/ui/gradient-floor'
import type { CinemaPalette, CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import type { Category, Choice } from './guidance'
import { GuideIcon } from './guidance-picker'
import './toolbar.css'

export function VideoToolbarToggleIcon() {
  const id = useId()
  return (
    <svg
      viewBox="0 0 30 24"
      fill="none"
      aria-hidden
      className="pointer-events-none overflow-visible drop-shadow-[0_0.6px_0.45px_#17102b33]"
    >
      <defs>
        <linearGradient id={`${id}-fabric`} x1=".3" y1="0" x2=".35" y2="1">
          <stop stopColor="#e4dbff" />
          <stop offset=".37" stopColor="#baa4fa" />
          <stop offset="1" stopColor="#7354b3" />
        </linearGradient>
        <linearGradient id={`${id}-slate`} x2=".28" y2="1">
          <stop stopColor="#646875" />
          <stop offset=".4" stopColor="#333441" />
          <stop offset="1" stopColor="#14151c" />
        </linearGradient>
        <linearGradient id={`${id}-metal`} x1="0" y1=".08" x2=".88" y2="1">
          <stop stopColor="#999397" />
          <stop offset=".23" stopColor="#f6f5ed" />
          <stop offset=".53" stopColor="#adafb9" />
          <stop offset=".75" stopColor="#ecebf2" />
          <stop offset="1" stopColor="#7a808f" />
        </linearGradient>
        <radialGradient id={`${id}-glass`} cx=".55" cy=".54" r=".53">
          <stop stopColor="#080925" />
          <stop offset=".32" stopColor="#252569" />
          <stop offset=".54" stopColor="#245afa" />
          <stop offset=".65" stopColor="#57d8fd" />
          <stop offset=".76" stopColor="#292f55" />
          <stop offset="1" stopColor="#090b10" />
        </radialGradient>
      </defs>
      <g className="video-pocket">
        <path d="M9 11V8q0-2.6 2.7-2.6h6.6Q21 5.4 21 8v3" stroke="#4b3d7c" strokeWidth="2.9" />
        <path d="M9 9V8q0-2.6 2.7-2.6h6.6Q21 5.4 21 8v1" stroke="#e4dbff" strokeWidth="1.25" />
        <rect x="2.5" y="8" width="25" height="14.5" rx="3.25" fill="#4b3d7c" />
        <g className="video-pocket-swatches">
          <g transform="rotate(-22 9 10)">
            <rect x="3" y="2.1" width="8.6" height="12.3" rx="1.6" fill="#f2eaff" />
            <path d="M4 3.25h6.6V6H4Z" fill="#f35491" />
            <path d="M4 6.3h6.6v2.6H4Z" fill="#9c63ff" />
            <path d="M4 9.2h6.6V12H4Z" fill="#43aeff" />
          </g>
        </g>
        <g className="video-pocket-slate">
          <g transform="rotate(23 21 10)">
            <rect x="18.2" y="1.2" width="7.8" height="14" rx="1.45" fill={`url(#${id}-slate)`} />
            <path d="M18.2 4V2.5q0-1.3 1.4-1.3h5Q26 1.2 26 2.5V4Z" fill="#fff" />
            <path
              d="m19.5 1.2 1.8 2.9h2.05l-1.8-2.9ZM24 1.2l2 2.9V2.5q0-1.3-1.6-1.3Z"
              fill="#23222d"
            />
            <path d="M19.5 6h5.2m-5.2 2h5.2" stroke="#e0dee7" strokeWidth=".75" />
          </g>
        </g>
        <g className="video-pocket-lens">
          <g transform="translate(14 7.8) scale(.83)">
            <circle r="8.6" fill="#090911" />
            <circle r="8" fill={`url(#${id}-metal)`} />
            <circle r="7.1" fill="#191c23" />
            <circle r="6.3" fill={`url(#${id}-glass)`} />
            <ellipse
              cx="-1.5"
              cy="-3"
              rx="2.6"
              ry=".85"
              fill="#fff"
              opacity=".84"
              transform="rotate(-22)"
            />
            <circle cx="2.4" cy="3.2" r=".85" fill="#c0f8ff" />
          </g>
        </g>
        <path
          d="M2.1 9.8q0-1 1.3-.75c6.7 2 16.5 2 23.2 0q1.3-.25 1.3.75V19q0 4-4 4H6.1q-4 0-4-4Z"
          fill={`url(#${id}-fabric)`}
          stroke="#baa4ee"
          strokeWidth=".55"
        />
        <path
          d="M2.9 10c6 2 18 2 24.2 0"
          stroke="#f7f3ff"
          strokeWidth=".85"
          strokeLinecap="round"
        />
        <path
          d="M4 13v6q0 2.1 2.1 2.1h17.8Q26 21.1 26 19v-6"
          stroke="#e4dbff"
          strokeWidth=".66"
          strokeDasharray="1.2 1.1"
          strokeLinecap="round"
        />
        <path
          className="video-pocket-arrow"
          d="m10.8 14.95 4.2 3.3 4.2-3.3"
          stroke="#321e59"
          strokeWidth="2.5"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </g>
    </svg>
  )
}

export function VideoToolbarLight({ open }: { open: boolean }) {
  return (
    <div className="video-toolbar-light" data-open={open} aria-hidden>
      <GradientFloorLayers phase={1.843} />
    </div>
  )
}

const needleAngles = { 'Single shot': -31, Calm: -14, Dynamic: 5, Chaotic: 43 }
const irisAngles = { Modern: 44, '35mm Film': 22, '8mm Film': 84, 'DV Camcorder': -26 }

function PaceMeter({ pace }: { pace: NonNullable<CinemaVideo['pace']> }) {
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

export function VideoToolbarDial({
  kind,
  selected,
  option,
  video,
  palette,
}: {
  kind: Category | 'camera'
  selected: boolean
  option?: Choice
  video: CinemaVideo
  palette?: CinemaPalette
}) {
  function preview() {
    if (kind === 'style' && option?.cover) {
      return <img className="size-full object-cover" src={option.cover} alt="" />
    }
    if (kind === 'palette' && palette) {
      return palette.colors.map((color, i) => (
        <span key={i} className="flex-1" style={{ backgroundColor: color }} />
      ))
    }
    if (kind === 'composition' && option) return <GuideIcon id={option.id} dial />
    if (kind === 'pace' && video.pace) return <PaceMeter pace={video.pace} />

    // The lens and settings without a cover (genre, era, lighting) use only the dial's center.
    const camera = kind === 'camera'
    return (
      <>
        <span
          className="video-toolbar-core"
          style={
            camera
              ? { transform: `rotate(${video.camera ? irisAngles[video.camera] : 12}deg)` }
              : undefined
          }
        />
        {camera && <span className="video-toolbar-glint" />}
      </>
    )
  }
  return (
    <span className="video-toolbar-dial" data-dial={kind} aria-hidden>
      {selected ? (
        <span className="video-toolbar-face">{preview()}</span>
      ) : (
        <span className="video-toolbar-bezel" />
      )}
    </span>
  )
}
