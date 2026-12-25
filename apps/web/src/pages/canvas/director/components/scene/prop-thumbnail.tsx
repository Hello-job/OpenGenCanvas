import { useId, type ReactNode } from 'react'
import { Box } from 'lucide-react'
import type { DirectorPropModelDefinition } from '../../model-library/prop-models'

// 三个可见面的投影共用同一组边，缩放卡片时保持轮廓闭合。
function Block({
  x,
  y,
  width,
  depth,
  height,
}: {
  x: number
  y: number
  width: number
  depth: number
  height: number
}) {
  const top = y - height
  const rise = depth * 0.5
  const drop = width * 0.26
  return (
    <g>
      <path
        d={`M${x} ${top} l${width} ${drop} v${height} l${-width} ${-drop} Z`}
        fill="currentColor"
      />
      <path
        d={`M${x + width} ${top + drop} l${depth} ${-rise} v${height} l${-depth} ${rise} Z`}
        fill="color-mix(in srgb, currentColor 70%, black)"
      />
      <path
        d={`M${x} ${top} l${depth} ${-rise} l${width} ${drop} l${-depth} ${rise} Z`}
        fill="color-mix(in srgb, currentColor 78%, white)"
      />
    </g>
  )
}

export function PropThumbnail({ model }: { model: DirectorPropModelDefinition }) {
  const gradient = useId()
  const className = 'block aspect-[7/5] w-full rounded-control bg-inset object-contain'

  if (model.glbUrl && !model.thumbnailUrl) {
    return (
      <span
        aria-hidden="true"
        className="grid aspect-[7/5] w-full place-items-center rounded-control bg-inset text-muted-foreground"
      >
        <Box className="size-6" />
      </span>
    )
  }

  if (model.thumbnailUrl) {
    return (
      <img
        src={model.thumbnailUrl}
        alt=""
        loading="lazy"
        decoding="async"
        draggable={false}
        width={256}
        height={176}
        className={className}
      />
    )
  }

  let shape: ReactNode
  switch (model.id) {
    case 'cube':
      shape = (
        <g>
          <path d="m80 35 30 16-30 16-30-16Z" fill="#f6f8fc" />
          <path d="m50 51 30 16v28L50 79Z" fill="#d2dae6" />
          <path d="m80 67 30-16v28L80 95Z" fill="#bfc9d8" />
        </g>
      )
      break
    case 'cone':
      shape = (
        <g>
          <path d="M80 31 49 82Q79 96 111 82Z" fill="#c9d3df" />
          <path d="M80 31 49 82Q63 88 80 87Z" fill="#dfe6ee" />
          <ellipse cx="80" cy="82" rx="30" ry="6" fill="#eff3f8" />
        </g>
      )
      break
    case 'cylinder':
      shape = (
        <g>
          <path d="M52 47h56v38a28 7 0 0 1-56 0Z" fill="#cbd5e1" />
          <path d="M52 47h28v45q-28 0-28-7Z" fill="#dae2ed" />
          <ellipse
            cx="80"
            cy="85"
            rx="28"
            ry="6"
            fill="#d5dde7"
            stroke="#bdc8d6"
            strokeWidth=".6"
          />
          <ellipse cx="80" cy="47" rx="28" ry="8" fill="#f5f8fc" />
        </g>
      )
      break
    case 'capsule':
      shape = (
        <g>
          <rect x="60" y="31" width="40" height="73" rx="20" fill="#cbd5e1" />
          <path d="M60 51a20 20 0 0 1 40 0Z" fill="#edf2f8" />
          <path d="M60 51h20v13q-14 0-20 15Z" fill="#dfe7f1" />
        </g>
      )
      break
    case 'sphere':
      shape = (
        <g>
          <defs>
            <linearGradient id={gradient} x2=".65" y2="1">
              <stop stopColor="#c0cad6" />
              <stop offset="1" stopColor="#e2e7ee" />
            </linearGradient>
          </defs>
          <circle cx="80" cy="69" r="27" fill={`url(#${gradient})`} />
          <ellipse cx="71" cy="56" rx="8" ry="4" fill="#edf1f6" opacity=".65" />
        </g>
      )
      break
    case 'chair':
    case 'table': {
      const chair = model.id === 'chair'
      const x = chair ? 52 : 35
      const width = chair ? 37 : 68
      const seat = chair ? 58 : 50
      shape = (
        <>
          {[19, 2].flatMap((depth) =>
            [1, width - 5].map((side) => (
              <Block
                key={`${depth}-${side}`}
                x={x + side + depth}
                y={83 + side * 0.26 - depth * 0.5}
                width={4}
                depth={3}
                height={83 - seat}
              />
            )),
          )}
          <Block x={x} y={seat + 4} width={width} depth={24} height={5} />
          {chair && <Block x={x + 20} y={seat - 11} width={width} depth={4} height={32} />}
        </>
      )
      break
    }
    case 'sofa':
      shape = (
        <>
          <Block x={32} y={70} width={68} depth={27} height={17} />
          <Block x={53} y={49} width={68} depth={6} height={24} />
          <Block x={38} y={54} width={55} depth={21} height={6} />
          <Block x={32} y={58} width={7} depth={25} height={16} />
          <Block x={93} y={74} width={7} depth={25} height={16} />
        </>
      )
      break
    case 'crate':
      shape = (
        <>
          <Block x={43} y={73} width={48} depth={25} height={35} />
          <g color="color-mix(in srgb, currentColor 86%, black)">
            <Block x={43} y={74} width={4} depth={3} height={37} />
            <Block x={87} y={85} width={4} depth={3} height={37} />
            <Block x={110} y={74} width={4} depth={3} height={37} />
          </g>
        </>
      )
      break
    case 'floor-lamp':
      shape = (
        <>
          <ellipse
            cx="80"
            cy="88"
            rx="16"
            ry="6"
            fill="color-mix(in srgb, currentColor 75%, black)"
          />
          <path d="M80 87V32" stroke="currentColor" strokeWidth="4" />
          <path d="M80 14 59 44Q77 56 101 44Z" fill="currentColor" />
          <path d="M80 14 101 44Q95 48 89 48Z" fill="color-mix(in srgb, currentColor 70%, black)" />
        </>
      )
      break
  }
  return (
    <svg
      viewBox="0 0 160 110"
      aria-hidden="true"
      focusable="false"
      className={className + ' h-auto! w-full!'}
      color={model.color}
    >
      {shape}
    </svg>
  )
}
