import { useState } from 'react'
import { ChevronsLeftRight, Columns2 } from 'lucide-react'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import type { CinemaLight, CinemaPalette, CinemaVideo } from '@/pages/canvas/editor/cinema-look'
import { poster } from '../previews'
import { lightStyle, optics, paletteStyle, scenes, type Page } from './looks'

type Props = {
  page: Page
  palette?: CinemaPalette
  video: CinemaVideo
  lights?: CinemaLight[]
}

export function Monitor({ page, palette, video, lights }: Props) {
  const [scene, setScene] = useState(0)
  const [compare, setCompare] = useState(page === 'palette')
  const [split, setSplit] = useState(47)
  const shot = poster('palette/' + scenes[scene])
  const { zoom, blur, filter } = optics(video, palette)
  const imageStyle = { transform: 'scale(' + zoom + ')', filter }
  return (
    <div className="vf-stage" data-scene={scene}>
      <img className="vf-original" alt={m.scenes[scene]} src={shot} />
      <div
        className="vf-effects"
        style={{ clipPath: compare ? 'inset(0 0 0 ' + split + '%)' : undefined }}
        aria-hidden
      >
        <img src={shot} alt="" style={imageStyle} />
        {blur > 0 && (
          <img
            className="vf-bokeh"
            src={shot}
            alt=""
            style={{
              ...imageStyle,
              filter: (filter === 'none' ? '' : filter) + ' blur(' + blur + 'px)',
            }}
          />
        )}
        {lights && (
          <>
            <div className="vf-shade" style={{ opacity: lights[0].brightness / 145 }} />
            {lights.map((light, i) => (
              <div key={i} className="vf-beam" style={lightStyle(light, video.lighting)} />
            ))}
          </>
        )}
        {palette && <div className="vf-grade" style={paletteStyle(palette)} />}
      </div>
      <div className="vf-guides" aria-hidden>
        <b />
        <b />
        <b />
        <b />
      </div>
      <div className="vf-frames" role="group" aria-label={m.examples}>
        {scenes.map((s, i) => (
          <button
            key={s}
            type="button"
            aria-label={m.scenes[i]}
            aria-pressed={scene === i}
            onClick={() => setScene(i)}
          >
            <img src={poster('palette/' + s)} alt="" />
          </button>
        ))}
      </div>
      <button
        type="button"
        className="vf-compare"
        aria-pressed={compare}
        onClick={() => setCompare(!compare)}
      >
        <Columns2 />
        {m.compare}
      </button>
      {compare && (
        <div className="vf-cut">
          <div className="vf-edge" style={{ left: split + '%' }}>
            <b>{m.original}</b>
            <ChevronsLeftRight />
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={split}
            aria-label={m.split}
            onChange={(e) => setSplit(e.target.valueAsNumber)}
          />
        </div>
      )}
    </div>
  )
}
