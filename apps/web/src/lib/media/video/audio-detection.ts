type AudioProbeVideo = HTMLVideoElement & {
  mozHasAudio?: boolean
  webkitAudioDecodedByteCount?: number
  audioTracks?: { length: number }
  captureStream?: () => MediaStream
}

export function probeVideoAudioAvailability(video: HTMLVideoElement) {
  const candidate = video as AudioProbeVideo
  if (typeof candidate.mozHasAudio === 'boolean') {
    return candidate.mozHasAudio
  }
  if (candidate.audioTracks) {
    return candidate.audioTracks.length > 0
  }
  if (candidate.captureStream && video.readyState >= 1) {
    try {
      return candidate.captureStream().getAudioTracks().length > 0
    } catch {
      // Some browsers expose captureStream but reject it for remote media.
    }
  }
  if (
    typeof candidate.webkitAudioDecodedByteCount === 'number' &&
    candidate.webkitAudioDecodedByteCount > 0
  ) {
    return true
  }
  return null
}
