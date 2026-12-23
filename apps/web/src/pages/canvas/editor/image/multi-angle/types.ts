export type ImageAngleValues = {
  rotate: number
  tilt: number
  zoom: number
  wideAngle: boolean
}

export type ImageAngleRequest = {
  yawDegrees: number
  pitchDegrees: number
  forwardAmount: number
  wideAngle: boolean
}
