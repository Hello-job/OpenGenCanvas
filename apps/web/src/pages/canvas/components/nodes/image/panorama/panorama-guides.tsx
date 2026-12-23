import { panoramaZoom, projectPanoramaAxes, type PanoramaView } from './panorama-view'
export function PanoramaGuides() {
  return (
    <div
      data-panorama-guides
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 grid grid-cols-3 grid-rows-3"
    >
      {Array.from({ length: 9 }, (_, index) => (
        <span
          key={index}
          className="border-white/40"
          style={{
            borderRightWidth: index % 3 < 2 ? 1 : 0,
            borderBottomWidth: index < 6 ? 1 : 0,
          }}
        />
      ))}
    </div>
  )
}

export function PanoramaDirection({ view }: { view: PanoramaView }) {
  const angles = Math.round(view.yaw) + '° / ' + Math.round(view.pitch) + '°'
  const zoom = Math.round(view.fov) + '° · ' + panoramaZoom(view.fov).toFixed(2) + '×'
  return (
    <div
      role="img"
      aria-label={'方向 ' + angles + '，视角及倍率 ' + zoom}
      className="pointer-events-none absolute right-2 bottom-2 flex w-24 flex-col items-center rounded-control bg-panel/70 p-1 text-sm text-foreground backdrop-blur-sm"
    >
      <svg className="size-14" viewBox="0 0 72 72" aria-hidden>
        {projectPanoramaAxes(view).map((axis) => (
          <g key={axis.label} stroke={axis.color} opacity={axis.depth < -0.2 ? 0.55 : 0.9}>
            <line x1={36} y1={40} x2={36 + axis.x * 24} y2={40 + axis.y * 24} />
            <text
              x={36 + axis.x * 29}
              y={43 + axis.y * 29}
              fill={axis.color}
              stroke="none"
              textAnchor="middle"
              fontSize={10}
            >
              {axis.label}
            </text>
          </g>
        ))}
      </svg>
      <span aria-hidden>{angles}</span>
      <span aria-hidden>{zoom}</span>
    </div>
  )
}
