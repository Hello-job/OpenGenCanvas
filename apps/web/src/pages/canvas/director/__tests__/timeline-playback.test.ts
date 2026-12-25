import { afterEach, describe, expect, it } from 'vitest'
import { createDefaultDirectorProject } from '@/pages/canvas/director/scene/defaults'
import { getDirectorTimelineDuration } from '@/pages/canvas/director/utils/camera-motion-timeline'
import { useDirectorDeskSessionStore as session } from '@/pages/canvas/director/store/director-session'

afterEach(() => {
  session.getState().setVideoExporting(false)
  session.getState().close()
})

describe('director timeline playback', () => {
  it('uses the saved duration without cutting a longer animation short', () => {
    const project = createDefaultDirectorProject()
    expect(getDirectorTimelineDuration(project)).toBe(6)
    project.timelineDuration = 2
    project.cameraTimeline = {
      tracks: [
        {
          id: 'track',
          name: '镜头',
          kind: 'camera',
          clips: [{ id: 'clip', pathId: 'path', name: '推近', start: 2, duration: 3 }],
        },
      ],
    }
    expect(getDirectorTimelineDuration(project)).toBe(5)
  })

  it('wraps preview playback and finishes recording once with loop enabled', () => {
    session.getState().open('timeline', { ...createDefaultDirectorProject(), timelineDuration: 5 })
    session.setState({ motionLoop: true, motionPlaying: true, motionProgress: 0.9 })
    session.getState().advanceMotion(1)
    expect(session.getState().motionProgress).toBeCloseTo(0.1)
    expect(session.getState().motionPlaying).toBe(true)
    session.getState().setVideoExporting(true)
    session.getState().advanceMotion(5)
    expect(session.getState().motionProgress).toBe(1)
    expect(session.getState().motionPlaying).toBe(false)
  })
})
