import { Vector3 } from 'three'
import { fit, type Actor } from './characters'
import { ease, type Pose } from './motion'

const { sin, cos, max, abs, PI } = Math
const origin = new Vector3()
const grip = new Vector3()
const goal = new Vector3()
const target = new Vector3()
const axis = new Vector3()
const direction = new Vector3()
const bend = new Vector3()
const vertical = new Vector3(0, 1, 0)

// Bend the elbow outwards while the hands reach for the prop or swing during a run.
function reach(limb: Actor['arms'][number], bendZ: number) {
  const { s, arm, elbow, hand, upper, lower } = limb
  const h = hand.position.subVectors(goal, arm.position)
  direction.copy(h).normalize()
  axis.set(s * 0.72, -0.85, bendZ)
  axis.addScaledVector(direction, -direction.dot(axis)).normalize()
  bend
    .copy(h)
    .multiplyScalar(0.52)
    .addScaledVector(axis, Math.sqrt(max(0.001, 0.302 ** 2 - h.lengthSq() * 0.25)))
  fit(upper, origin, bend)
  fit(lower, bend, h)
  elbow.position.copy(bend)
}

export function poseActor(c: Actor, p: Pose, time: number, greeting: number, clapTime: number) {
  const { id, slate } = c
  const { run, phase, hop, press, ready } = p
  const { plank, tool, roller } = c.painting
  const contact = p.paint
  const swing = contact ? sin(contact.beat) : 0
  const sway = contact ? cos(contact.beat) : 0
  plank.visible = tool.visible = !!contact
  roller.visible = !!contact && id === 0
  c.shadow.visible = !contact
  const idle = sin(time * 2.91 + id * 1.466),
    wave = sin(time * 3.24 + id * 1.7)
  const stride = sin(phase),
    ck = cos(phase)
  const lift = run * 0.098 * stride * stride + hop
  const clap = sin(PI * ease(0, 0.625, clapTime))
  const salute = ready * max(clap, greeting)
  c.root.position.y = lift
  c.turn.rotation.y = p.yaw
  c.shadow.material.opacity = 0.87 * (1 - run * 0.67)
  c.shadow.position.y = -lift
  c.hip.position.y = 0.67 - press + 0.013 * idle + 0.019 * run - (contact ? 0.04 + 0.018 * sway : 0)
  c.body.rotation.set(
    0.023 * wave + run * 0.225 - 0.63 * press + 0.083 * clap + (contact ? 0.11 + 0.085 * swing : 0),
    stride * run * 0.173 + 0.15 * swing,
    0.015 * idle + ck * run * 0.065 + 0.065 * sway,
  )
  c.head.rotation.set(
    -0.045 +
      idle * 0.031 -
      run * 0.143 +
      clap * 0.167 +
      0.06 * press -
      (contact ? 0.22 + 0.07 * swing : 0),
    -0.061 * wave - 0.134 * stride * run - (contact?.side ?? 0) * (0.32 + 0.1 * sway),
    ready * (0.05 * idle + (id - 1) * 0.045) - run * 0.039 * stride,
  )
  c.tail.rotation.x = 0.18 + run * (0.89 + 0.22 * cos(phase * 2)) + 0.12 * wave
  c.tail.rotation.z = -0.19 + 0.16 * idle + 0.16 * stride * run
  const blink = (time + id * 1.735) % (3.55 + 0.35 * id)
  for (const eye of c.eyes) eye.scale.y = 1 - 0.94 * max(0, 1 - abs(blink - 0.104) / 0.082)
  for (const { s, thigh, knee, ankle } of c.feet) {
    const z = s * stride,
      k = s * ck
    thigh.rotation.x = -0.07 - press * 2 + run * (-0.937 * z - 0.47 * max(0, -k))
    thigh.rotation.z = 0.075 * s + run * 0.049 * s
    knee.rotation.x = 0.12 + press * 4 + run * (0.194 + 1.1 * max(0, -k))
    ankle.rotation.x = -0.033 + run * 0.424 * max(0, -z)
    ankle.rotation.y = s * 0.126
  }
  c.prop.visible = ready > 0.02
  c.prop.scale.setScalar(id === 0 ? 0.95 * ready : ready)
  if (slate) {
    slate.bar.rotation.z =
      clapTime < 0.79 ? (1 - ease(0.088, 0.243, clapTime)) * 0.512 : 0.46 + 0.034 * idle
    const snap = sin(PI * ease(0.224, 0.467, clapTime))
    slate.snap.visible = snap > 0.01
    if (snap > 0.01) slate.snap.scale.setScalar(snap)
  }
  for (const limb of c.arms) {
    const s = limb.s
    goal.set(0.45 * s, 0.055 + 0.022 * idle, 0.123)
    if (slate) {
      goal.lerp(target.set(0.366 * s, 0.238, 0.441), ready)
      if (s > 0) {
        const a = slate.bar.rotation.z
        goal.lerp(
          target.set(-0.343 + 0.747 * cos(a), 0.573 + 0.712 * sin(a), 0.454),
          ready * ease(0.012, 0.13, clapTime) * (1 - ease(0.32, 0.55, clapTime)),
        )
      }
    } else if (id === 1) {
      if (s < 0) goal.lerp(target.set(-0.42, 0.025, 0.303), ready)
      else
        goal.lerp(
          target.set(0.591 + 0.11 * sin(time * 15), 0.97 + 0.067 * cos(time * 14), 0.241),
          salute,
        )
    } else goal.lerp(target.set(0.31 * s, 0.314, 0.507), ready)
    goal.lerp(target.set(0.45 * s, 0.169 + 0.18 * (1 - s * ck), 0.126 - 0.405 * s * stride), run)
    if (contact) {
      if (s === -contact.side) goal.set(0.36 * s, 0.54 + 0.24 * swing, 0.54 + 0.09 * sway)
      else goal.set(0.44 * s, 0.18 + 0.09 * sway, 0.24)
    }
    reach(limb, 0.05 * run - 0.22)
  }
  if (contact) {
    const hand = c.arms[contact.side === 1 ? 0 : 1].hand
    c.rig.worldToLocal(hand.getWorldPosition(grip))
    target.set((contact.tipX - p.x) / p.unit, (p.y - contact.tipY) / p.unit, 0.12)
    tool.position.copy(grip)
    roller.position.copy(target)
    roller.rotation.set(0.04, contact.beat, 0.1 * swing)
    direction.subVectors(target, grip)
    tool.scale.y = direction.length()
    tool.quaternion.setFromUnitVectors(vertical, direction.normalize())
  }
}
