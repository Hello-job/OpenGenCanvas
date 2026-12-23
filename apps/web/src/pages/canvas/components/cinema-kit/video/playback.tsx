import { useEffect, useRef, useState } from 'react'
import { useReducedMotion } from 'motion/react'
import { AudioLines, Volume2, VolumeX } from 'lucide-react'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { clip, poster } from './previews'
import { createTickPlayer } from './tick-audio'

let enabled = true
export function useReelAudio() {
  const [player] = useState(createTickPlayer)
  const [ticks, setTicks] = useState(enabled)
  const [sound, setSound] = useState(false)
  useEffect(() => {
    void player.prime()
    return player.dispose
  }, [player])
  return {
    sound,
    tick: (velocity?: number) => {
      if (ticks) player.play(velocity)
    },
    buttons: (film: boolean) => (
      <div className="reel-audio" data-reel-control="" data-sound="">
        <button
          type="button"
          title={ticks ? m.muteTicks : m.enableTicks}
          aria-label={ticks ? m.muteTicks : m.enableTicks}
          aria-pressed={ticks}
          onClick={() => {
            enabled = !ticks
            setTicks(enabled)
            if (enabled) player.play()
          }}
        >
          <AudioLines size={15} />
        </button>
        {film && (
          <button
            type="button"
            title={sound ? m.muteSound : m.playSound}
            aria-label={sound ? m.muteSound : m.playSound}
            aria-pressed={sound}
            onClick={() => setSound(!sound)}
          >
            {sound ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        )}
      </div>
    ),
  }
}

export function PreviewVideo({
  file,
  sound = false,
  motion = false,
  segments = 0,
}: {
  file: string
  sound?: boolean
  motion?: boolean
  segments?: number
}) {
  const ref = useRef<HTMLVideoElement>(null)
  const progress = useRef<HTMLSpanElement>(null)
  const reduced = useReducedMotion()
  useEffect(() => {
    const el = ref.current
    if (!el) return
    el.muted = !sound
    el.volume = 0.55
    const observe = new IntersectionObserver((entries) => {
      if (entries[0].isIntersecting && (!reduced || sound)) {
        void el.play().catch(() => {
          if (el.isConnected && !el.paused) return
          if (!el.muted && el.isConnected) {
            el.muted = true
            void el.play().catch(() => {})
          }
        })
      } else el.pause()
    })
    observe.observe(el)
    return () => {
      observe.disconnect()
      el.pause()
    }
  }, [file, sound, reduced])
  return (
    <>
      <video
        key={file}
        ref={ref}
        src={clip(file)}
        muted
        playsInline
        loop
        preload={motion ? 'metadata' : 'none'}
        className="absolute inset-0 size-full object-cover"
        poster={motion ? undefined : poster(file)}
        aria-hidden
        disablePictureInPicture
        onTimeUpdate={
          segments
            ? (e) => {
                const v = e.currentTarget
                if (progress.current && v.duration)
                  progress.current.style.transform = 'scaleX(' + v.currentTime / v.duration + ')'
              }
            : undefined
        }
      />
      {!!segments && (
        <span className="reel-progress" style={{ maskSize: 100 / segments + '% 100%' }}>
          <span ref={progress} />
        </span>
      )}
    </>
  )
}
