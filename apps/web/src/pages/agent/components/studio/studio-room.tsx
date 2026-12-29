import type { StudioFrame } from '../../utils/studio-activity'
import { StudioFloor } from './studio-floor'
import decor from './decor.png'
import room from './room.png'

export default function StudioRoom({ frame }: { frame: StudioFrame }) {
  return <StudioFloor key={frame.id} frame={frame} room={room} decor={decor} />
}
