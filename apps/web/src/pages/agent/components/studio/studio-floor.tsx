import { useEffect, useEffectEvent, useLayoutEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react'
import { studioMessages as copy } from '@/i18n/messages/agent-studio'
import { isWorking, type StudioFrame, type Worker } from '../../utils/studio-activity'
import {
  contact,
  createStudioMotion,
  desks,
  pages,
  participating,
  type Performer,
  type View,
} from '../../utils/studio-motion'
import { paintActor } from './pixel-actor'
import { paintStation } from './workstation'
import './studio.css'

const appearances = {
  main: 2,
  code: 3,
  art_direction: 0,
  cinematography: 1,
  character_design: 0,
  storyboard: 1,
  audio: 3,
  assistant: 3,
}
const name = (worker: Worker) => copy.roles[worker.role]
function actorStatus({ pose, worker }: Performer, pass: View['pass']) {
  if (pose.action === 'receive') return pose.time > contact / 2 ? copy.ack : copy.receiving
  if (pose.action === 'give') return copy.giving
  if (pose.action === 'await') return copy.readyToMeet
  return participating(pass, worker.id) ? copy.going : copy.activity[worker.activity]
}

function Desk({ slot, person, clock }: { slot: number; person?: Performer; clock: number }) {
  const desk = useRef<HTMLCanvasElement>(null)
  const activity = person?.worker.activity ?? 'idle'
  const active = person?.pose.action === 'work'
  const time = active ? clock : 0
  useLayoutEffect(() => {
    paintStation(desk.current!, slot, activity, active, time)
  }, [slot, activity, active, time])
  return (
    <canvas
      className="studio-desk"
      width={100}
      height={66}
      ref={desk}
      style={{ left: (desks[slot] / 48) * 100 + '%' }}
      aria-hidden
    />
  )
}

function Member({ person, view }: { person: Performer; view: View }) {
  const actor = useRef<HTMLCanvasElement>(null)
  const { pose, worker } = person
  const active = pose.action === 'work'
  const exchanging = participating(view.pass, worker.id)
  useLayoutEffect(() => {
    paintActor(actor.current!, appearances[worker.role], pose, view.clock)
  }, [pose, view.clock, worker])
  return (
    <div
      className="studio-worker"
      style={{
        left: (pose.x / 48) * 100 + '%',
        top: (pose.y / 32) * 100 + '%',
        zIndex: Math.round(pose.y * 2),
      }}
      data-action={pose.action}
      data-active={active || !!exchanging}
    >
      <canvas ref={actor} width={80} height={64} aria-hidden />
      <span>
        {name(worker)} · {actorStatus(person, view.pass)}
      </span>
    </div>
  )
}

function summary(frame: StudioFrame, view: View) {
  if (frame.offline) return copy.offline
  if (view.pass) {
    const a = frame.workers.find((w) => w.id === view.pass?.from)
    const b = frame.workers.find((w) => w.id === view.pass?.to)
    const second = frame.workers.find((w) => w.id === view.pass?.second?.to)
    if (b && second) return copy.assigningPair(name(b), name(second))
    if (a && b)
      return view.pass.assignment ? copy.assigning(name(b)) : copy.handoff(name(a), name(b))
  }
  const busy = frame.workers.filter((w) => isWorking(w.activity)).length
  if (busy) return copy.count(busy)
  const activity = frame.workers[0].activity
  if (activity === 'done') return copy.finished
  if (activity === 'approval' || activity === 'issue') return copy.review
  if (activity === 'idle') return copy.ready
  return copy.activity[activity]
}

export function StudioFloor({
  frame,
  room,
  decor,
  preview = false,
  paused: controlled,
}: {
  frame: StudioFrame
  room: string
  decor: string
  preview?: boolean
  paused?: boolean
}) {
  const [page, setPage] = useState(0)
  const count = pages(frame)
  const index = Math.min(page, count - 1)
  const [hold, setHold] = useState(
    () => window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  )
  const paused = controlled ?? hold
  const [advance] = useState(() => createStudioMotion())
  const [view, setView] = useState<View>({ clock: 0, people: [] })
  const viewport = useRef<HTMLDivElement>(null)
  const last = useRef('')
  const signature = JSON.stringify([index, frame])
  const tick = useEffectEvent((ms: number, still = false) =>
    setView(advance(frame, index, ms, still)),
  )
  useLayoutEffect(() => {
    if (paused && last.current === signature) return
    last.current = signature
    tick(0, paused)
  }, [signature, paused])
  useEffect(() => {
    if (paused || frame.offline) return
    let last = performance.now(),
      handle = 0
    function animate(t: number) {
      if (t - last >= 40) {
        tick(t - last)
        last = t
      }
      handle = requestAnimationFrame(animate)
    }
    handle = requestAnimationFrame(animate)
    return () => cancelAnimationFrame(handle)
  }, [paused, frame.offline])
  const follow =
    (view.pass?.assignment ? view.pass.to : view.pass?.from) ??
    view.people.find((p) => isWorking(p.worker.activity))?.worker.id
  const midpoint = useEffectEvent(() => {
    if (view.pass?.second) return desks[0] - 2
    const member = view.people.find((p) => p.worker.id === follow)
    return member && view.pass ? (desks[member.slot] + desks[0]) / 2 - 1 : desks[member?.slot ?? 0]
  })
  useEffect(() => {
    const el = viewport.current
    if (!el || el.scrollWidth <= el.clientWidth) return
    el.scrollTo({
      left: (el.scrollWidth * midpoint()) / 48 - el.clientWidth / 2,
      behavior: paused ? 'instant' : 'smooth',
    })
  }, [follow, view.pass?.key, view.pass?.second?.key, index, paused])
  return (
    <div className="studio-stage" data-preview={preview}>
      <div className="studio-viewport" ref={viewport}>
        <div className="studio-map" style={{ backgroundImage: 'url(' + room + ')' }}>
          {['rug', 'sofa', 'table', 'boxes'].map((key) => (
            <div
              aria-hidden
              key={key}
              className={'studio-decor studio-' + key}
              style={{ backgroundImage: 'url(' + decor + ')' }}
            />
          ))}
          {desks.map((x, slot) => (
            <Desk key={x} slot={slot} person={view.people[slot]} clock={view.clock} />
          ))}
          {view.people.map((p) => (
            <Member key={p.worker.id} person={p} view={view} />
          ))}
        </div>
      </div>
      <div className="studio-bar">
        <span role="status">
          {preview && <b>{copy.demo}</b>}
          {summary(frame, view)}
        </span>
        {count > 1 && (
          <>
            <button
              type="button"
              aria-label={copy.previous}
              disabled={!index}
              onClick={() => setPage(index - 1)}
            >
              <ChevronLeft />
            </button>
            {index + 1}/{count}
            <button
              type="button"
              aria-label={copy.next}
              disabled={index + 1 === count}
              onClick={() => setPage(index + 1)}
            >
              <ChevronRight />
            </button>
          </>
        )}
        {controlled === undefined && (
          <button
            type="button"
            title={paused ? copy.resume : copy.pause}
            aria-label={paused ? copy.resume : copy.pause}
            onClick={() => setHold(!paused)}
          >
            {paused ? <Play /> : <Pause />}
          </button>
        )}
      </div>
    </div>
  )
}
