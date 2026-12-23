export type VideoFrameKind = 'first' | 'last' | 'current'

export type CapturedVideoFrame = {
  blob: Blob
  width: number
  height: number
  time: number
}
