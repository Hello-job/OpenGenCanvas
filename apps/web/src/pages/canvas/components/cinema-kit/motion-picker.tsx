import { PreviewVideo } from './video/playback'
import { videoCinemaMessages as m } from '@/i18n/messages/video-cinema'
import { useEffect, useRef, useState } from 'react'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { cinemaMotionDirections, cinemaMotions } from '@/constants/cinema-kit'
import { cn } from '@opengencanvas/ui/lib/utils'

type Motion = (typeof cinemaMotions)[number]
const shots: Record<Motion, string[]> = {
  迎面跟拍: ['scale(1.05)', 'scale(1.25)'],
  侧面跟拍: ['scale(1.35) translateX(-9%)', 'scale(1.35) translateX(9%)'],
  镜头左移: ['scale(1.4) translateX(-12%)', 'scale(1.4) translateX(12%)'],
  镜头右移: ['scale(1.4) translateX(12%)', 'scale(1.4) translateX(-12%)'],
  镜头上移: ['scale(1.4) translateY(-12%)', 'scale(1.4) translateY(12%)'],
  镜头下移: ['scale(1.4) translateY(12%)', 'scale(1.4) translateY(-12%)'],
  急速推进: ['scale(1)', 'scale(1.1)', 'scale(2.4)'],
  急速后移: ['scale(2.4)', 'scale(1.3)', 'scale(1)'],
  FPV穿越机: ['scale(1.3) rotate(-8deg)', 'scale(1.7) rotate(8deg)', 'scale(2.4)'],
  一镜到底: ['scale(1.2)', 'scale(1.4) translateX(9%)', 'scale(1.65) translateY(8%)'],
  盘旋抬升: [
    'scale(1.4) rotate(-12deg) translateY(-5%)',
    'scale(1.5) rotate(12deg) translateY(8%)',
  ],
  手持拍摄: [
    'scale(1.1) rotate(-1deg)',
    'scale(1.12) translateY(2%)',
    'scale(1.1) rotate(2deg)',
    'scale(1.12) translateX(-2%)',
  ],
  低角度环绕: [
    'perspective(250px) scale(1.5) rotateY(-18deg) rotateX(6deg)',
    'perspective(250px) scale(1.5) rotateY(18deg) rotateX(6deg)',
  ],
  第一视角: [
    'scale(1.15)',
    'scale(1.25) translateY(2%)',
    'scale(1.35) translateY(-2%)',
    'scale(1.45)',
  ],
  希区柯克: ['perspective(250px) scale(1.1)', 'perspective(120px) scaleX(1.7) scaleY(1.12)'],
  子弹时间: [
    'perspective(200px) scale(1.3) rotateY(-18deg)',
    'perspective(200px) scale(1.3) rotateY(18deg)',
  ],
  快速摇摄: [
    'scale(1.6) translateX(16%)',
    'scale(1.6) translateX(15%)',
    'scale(1.6) translateX(-16%)',
  ],
  定格抽帧: ['scale(1.1)', 'scale(1.25) translateX(5%)', 'scale(1.5) translateY(-6%)'],
  焦点转移: ['scale(1.05)', 'scale(1.12)'],
  机械臂: [
    'scale(1.45) rotate(-10deg) translate(-6%,6%)',
    'scale(1.2)',
    'scale(1.45) rotate(10deg) translate(6%,-6%)',
  ],
}

function MotionOption({
  name,
  selected,
  select,
}: {
  name: Motion
  selected: boolean
  select: () => void
}) {
  const preview = useRef<HTMLImageElement>(null)
  const [hovered, setHovered] = useState(false)
  const [focused, setFocused] = useState(false)
  const playing = hovered || focused
  useEffect(() => {
    if (
      !playing ||
      !preview.current ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    )
      return
    const frames = shots[name].map((transform, i) => ({
      transform,
      filter: name === '焦点转移' && i === 0 ? 'blur(5px)' : 'none',
    }))
    const animation = preview.current.animate(frames, {
      duration: 1600,
      easing: name === '定格抽帧' ? 'steps(3,end)' : 'ease-in-out',
      iterations: Infinity,
      direction: 'alternate',
    })
    return () => animation.cancel()
  }, [name, playing])
  return (
    <Button
      variant="ghost"
      aria-pressed={selected}
      title={cinemaMotionDirections[name]}
      className="flex h-auto min-w-0 flex-col gap-2 p-1 font-normal"
      onClick={select}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => setHovered(false)}
    >
      <span
        className={cn(
          'aspect-square w-full overflow-hidden rounded-control',
          selected && 'ring-1 ring-selection',
        )}
      >
        <img
          ref={preview}
          src="/tool-examples/digital-human/lifestyle.webp"
          alt=""
          className="size-full object-cover"
          style={{ transform: shots[name][0] }}
        />
      </span>
      <span>{name}</span>
    </Button>
  )
}

export function MotionPicker({ save }: { save: (name: string, description: string) => void }) {
  return (
    <div className="reel-motion min-h-0 flex-1 overflow-y-auto overscroll-contain">
      <div className="reel-intro">
        <div>{m.sectionTitle.movement}</div>
        <p>{m.hint.movement}</p>
      </div>
      <div className="grid grid-cols-2 gap-x-2 gap-y-3 px-5 pb-5 sm:grid-cols-4">
        {Object.entries(m.motions).map(([name, description]) => (
          <button
            type="button"
            className="group min-w-0 cursor-pointer text-xs"
            key={name}
            title={description}
            onClick={() => save(name, description)}
          >
            <span className="relative mb-1.5 block aspect-square overflow-hidden rounded-lg border border-border bg-field">
              <PreviewVideo file={'motion/' + name.toLowerCase().replaceAll(' ', '-')} motion />
              <span className="absolute inset-0 grid place-items-center bg-black/40 text-white opacity-0 group-hover:opacity-100 group-focus-visible:opacity-100">
                {m.addMotion}
              </span>
            </span>
            {name}
          </button>
        ))}
      </div>
      <details className="px-5 pb-5">
        <summary className="cursor-pointer text-muted-foreground">{m.localMotions}</summary>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {cinemaMotions.map((name) => (
            <MotionOption
              key={name}
              name={name}
              selected={false}
              select={() => save(name, cinemaMotionDirections[name])}
            />
          ))}
        </div>
      </details>
    </div>
  )
}
