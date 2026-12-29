// Draw a 48-pixel character inside a larger transparent cell so props can
// reach outside the body. All limb joints snap to the logical pixel grid.
import { stride as STEP, contact as PASS, type Pose } from '../../utils/studio-motion'
type Surface = CanvasRenderingContext2D
type Brush = ReturnType<typeof brush>
const ink = '#331e36',
  dark = '#1e1c38',
  white = '#fff9e9',
  light = '#fffef9',
  blush = '#fa978c'
const coat = [
  ['#84283d', '#df3556', '#ff7270', '#fff9eb', '#edcdbb'],
  ['#223268', '#355fc1', '#638fee', '#373461', '#24213f'],
  ['#976344', '#f7d997', '#fff2c9', '#f38737', '#c45024'],
  ['#50275e', '#9160c7', '#cea0ff', '#d88951', '#a45231'],
]
const gold = '#ffca2f',
  orange = '#ec8325',
  jade = '#1ba38b',
  mint = '#80eece'
const twopi = 2 * Math.PI
const round = Math.round
export function brush(g: Surface) {
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    g.fillStyle = color
    g.fillRect(round(x), round(y), round(w), round(h))
  }
  const oval = (x: number, y: number, w: number, h: number, color: string) => {
    x = round(x)
    y = round(y)
    for (let i = -h; i <= h; i++) {
      const span = round(w * Math.sqrt(1 - (i * i) / ((h + 0.3) * (h + 0.3))))
      rect(x - span, y + i, span * 2 + 1, 1, color)
    }
  }
  const ball = (x: number, y: number, w: number, h: number, color: string, border = ink) => {
    oval(x, y, w, h, border)
    if (w && h) oval(x, y, w - 1, h - 1, color)
  }
  const line = (x: number, y: number, a: number, b: number, r: number, c: string) => {
    const count = Math.max(Math.abs(a - x), Math.abs(b - y), 1)
    for (let i = 0; i <= count; i++)
      rect(x + ((a - x) * i) / count - r, y + ((b - y) * i) / count - r, 2 * r + 1, 2 * r + 1, c)
  }
  const box = (x: number, y: number, w: number, h: number, c: string) => {
    rect(x, y, w, h, ink)
    rect(x + 1, y + 1, w - 2, h - 2, c)
  }
  const poly = (c: string, pts: [number, number][]) => {
    const ys = pts.map((p) => p[1])
    for (let y = Math.min(...ys); y <= Math.max(...ys); y++) {
      const intersections: number[] = []
      pts.forEach(([x1, y1], idx) => {
        const [x2, y2] = pts[(idx + 1) % pts.length]
        if ((y1 <= y && y2 > y) || (y1 > y && y2 <= y))
          intersections.push(round(x1 + ((x2 - x1) * (y - y1)) / (y2 - y1)))
      })
      intersections.sort((a, b) => a - b)
      for (let i = 1; i < intersections.length; i += 2)
        rect(intersections[i - 1], y, 1 + intersections[i] - intersections[i - 1], 1, c)
    }
  }
  return { rect, oval, ball, line, box, poly }
}
function head(g: Surface, d: Brush, id: number, side: boolean, back: boolean, blink: boolean) {
  const { rect, oval, ball, line, poly } = d
  const [, , , fur, shadow] = coat[id]
  const cx = 24
  if (id === 0 || id === 2) {
    for (const s of [-1, 1]) {
      g.save()
      g.translate(24, 0)
      g.scale(s, 1)
      const e = id === 0 ? 12 : 13
      poly(ink, [
        [e, 2],
        [e + 2, 4],
        [e + 2, 19],
        [0, 15],
        [e - 2, 2],
      ])
      poly(fur, [
        [e, 3],
        [e + 1, 5],
        [e + 1, 17],
        [1, 15],
        [e - 2, 4],
      ])
      if (!back)
        poly(id === 0 ? '#ffb2af' : '#87333a', [
          [e, 7],
          [e, 16],
          [4, 15],
        ])
      rect(e - 1, 4, 2, 2, id === 0 ? light : '#733037')
      g.restore()
    }
  }
  if (id === 3) {
    for (const s of [-1, 1]) {
      ball(cx + s * 11, 9, 5, 5, fur)
      oval(cx + s * 11, 9, 3, 3, '#9e4d2c')
    }
  }
  const face = id === 1 ? '#343260' : fur
  ball(24, 20, side ? 14 : 15, 12, shadow)
  oval(side ? 25 : 24, 19, 13, 10, face)
  oval(24, 15, 11, 6, face)
  if (id === 2) {
    poly(ink, [
      [9, 17],
      [6, 22],
      [10, 25],
      [16, 27],
      [35, 26],
      [42, 22],
      [37, 16],
    ])
    poly(fur, [
      [11, 16],
      [8, 22],
      [11, 24],
      [18, 25],
      [32, 26],
      [40, 22],
      [36, 16],
    ])
    rect(19, 10, 8, 2, '#ffb556')
  }
  if (id === 0) {
    rect(14, 11, 13, 4, fur)
    oval(22, 9, 10, 5, '#83233f')
    line(12, 11, 25, 3, 2, ink)
    line(22, 3, 32, 6, 2, ink)
    line(24, 3, 22, 1, 1, ink)
    line(13, 11, 24, 4, 1, '#f44763')
    poly('#df3153', [
      [11, 11],
      [20, 5],
      [27, 3],
      [33, 6],
      [31, 9],
      [20, 13],
      [11, 13],
    ])
    line(14, 10, 19, 7, 0, '#ff8790')
    rect(23, 2, 2, 2, '#ff6173')
    rect(12, 14, 6, 1, ink)
  }
  if (id === 1) {
    if (!back) {
      if (side) oval(32, 23, 6, 7, white)
      else for (const x of [18, 30]) oval(x, 23, 7, 7, white)
      oval(side ? 31 : 24, 27, side ? 6 : 10, 3, white)
    }
    ball(24, 10, 13, 8, '#285ab7')
    oval(22, 9, 10, 6, '#4685ee')
    ball(side ? 19 : 24, 3, 4, 3, '#407ae2')
    rect(side ? 18 : 22, 2, 4, 1, '#96c8ff')
    ball(24, 13, 15, 4, '#254699')
    for (let x = 11; x < 38; x += 3) rect(x, 10 + round(Math.abs(24 - x) / 5), 2, 3, '#558eef')
    rect(17, 6, 5, 1, '#89bcff')
  }
  if (id === 3) {
    ball(24, 15, 14, 11, fur)
    oval(24, 20, 13, 9, fur)
    line(13, 11, 19, 5, 1, '#226461')
    line(19, 5, 30, 5, 1, '#226461')
    line(30, 5, 36, 11, 1, '#226461')
    rect(18, 4, 13, 2, mint)
    for (const x of side ? [15] : [10, 38]) {
      ball(x, 20, 4, 7, '#227068')
      oval(x, 19, 3, 5, mint)
      rect(x - 1, 15, 2, 9, jade)
    }
  }
  if (back) return
  if (id === 2) {
    if (!side) oval(24, 26, 12, 4, white)
    for (const s of side ? [1] : [-1, 1]) {
      g.save()
      g.translate(cx, 0)
      g.scale(s, 1)
      poly(white, [
        [0, 25],
        [8, 23],
        [15, 22],
        [12, 26],
        [6, 30],
        [0, 30],
      ])
      g.restore()
    }
  }
  if (id === 3 || (side && id !== 1)) oval(side ? 34 : 24, 26, 5, 4, white)
  for (const x of side ? [32] : [17, 31]) {
    if (id === 2) {
      ball(x, 21, 5, 5, '#f9b264')
      rect(x - 3, 18, 2, 1, white)
      if (!side) rect(22, 20, 5, 1, ink)
      else line(20, 19, 27, 22, 0, ink)
    }
    if (blink) rect(x - 2, 22, 5, 1, ink)
    else {
      oval(x, 21, 2, 3, dark)
      rect(x, 19, 2, 2, light)
    }
    if (id !== 2) rect(x + (side ? -4 : x < 24 ? -4 : 1), 24, 4, 2, blush)
  }
  const nose = side ? 38 : 24
  if (id === 1) {
    ball(nose, 25, 4, 2, orange)
    rect(nose - 2, 24, 5, 1, gold)
  } else {
    rect(nose - 1, 24, 3, 2, ink)
    rect(nose, 26, 1, 1, ink)
    rect(nose - 2, 27, 2, 1, ink)
    if (!side) rect(nose + 1, 27, 2, 1, ink)
  }
  if (id === 0) {
    for (const s of side ? [1] : [-1, 1]) {
      line(24 + 11 * s, 24, 24 + 16 * s, 23, 0, '#9c6464')
      line(24 + 11 * s, 26, 24 + 16 * s, 27, 0, '#9c6464')
    }
  }
}
// One map cell spans 9.6 character pixels. Facing across five cells,
// each actor reaches the same midpoint at 24 pixels from its centre.
function passGesture(pose: Pose) {
  const giving = pose.action === 'give'
  if (!giving && pose.action !== 'receive') return null
  const u = pose.time / PASS
  const ease = (t: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, t)))) / 2
  const reach = ease(((giving ? u : 1 - u) - 0.06) / 0.36)
  const grip = ease(((giving ? 1 - u : u) - 0.17) / 0.3)
  return {
    x: round(24 + grip * (10 + reach * 9) + 3),
    y: round(36 - grip * (3 + reach * 8)),
    nod: giving ? 0 : round(3 * Math.sin(Math.PI * ease((u - 0.55) / 0.42))),
    lean: round(2 * reach * grip),
    glint: round(4 * Math.sin(Math.PI * ease((u - 0.41) / 0.25))),
  }
}
function tail(d: Brush, id: number, side: boolean, back: boolean, time: number, walking: boolean) {
  if (id !== 2 && id !== 0) return
  const c = coat[id][3]
  const { line, ball } = d
  const wag = round(Math.sin(time / (walking ? 99 : 510)) * 2)
  const x = side || back ? 17 : 30,
    k = side || back ? -1 : 1
  line(x, 40, x + 8 * k, 39 + wag, 2, ink)
  line(x, 39, x + 8 * k, 38 + wag, 1, c)
  if (id === 2) {
    ball(x + 8 * k, 37 + wag, 5, 5, c)
    ball(x + 12 * k, 34 + wag, 3, 3, white)
  } else {
    line(x + 8 * k, 39 + wag, x + 10 * k, 34 + wag, 2, ink)
    line(x + 8 * k, 39 + wag, x + 10 * k, 34 + wag, 1, c)
  }
}
function feet(d: Brush, id: number, side: boolean, back: boolean, phase: number, walking: boolean) {
  const { line, ball, rect } = d
  for (const s of [-1, 1]) {
    const travel = s * Math.cos(phase)
    const rise = walking ? Math.max(0, s * Math.sin(phase)) : 0
    const x = side ? 24 + round(6 * travel) : 24 + s * 4
    const y = 45 - round(rise * 3) + (side ? 0 : round((back ? -1 : 1) * travel))
    const shoe = id === 1 ? gold : '#965034'
    line(24 + s * (side ? 1 : 4), 38, x, y - 1, 2, ink)
    line(24 + s * (side ? 1 : 4), 38, x, y - 1, 1, id === 1 ? orange : '#563150')
    ball(side ? x + 1 : x, y, id === 1 ? 4 : 3, 2, shoe)
    rect(x - 1, y - 1, 3, 1, id === 1 ? '#ffeb8f' : '#d78045')
  }
}
function breakProp(d: Brush, pose: Pose) {
  const { rect, box, line, ball } = d
  const t = pose.time
  if (pose.action === 'coffee') {
    const sip = Math.max(0, Math.min(1, (t - 220) / 490, (1960 - t) / 500))
    const x = 35 + round(3 * sip)
    const y = 33 - round(10 * sip)
    box(x - 3, y + 1, 7, 6, mint)
    rect(x - 1, y + 3, 2, 2, ink)
    box(x, y, 10, 9, white)
    rect(x + 1, y + 1, 8, 2, '#84402e')
    rect(x + 1, y + 5, 8, 2, jade)
    rect(x + 2, y + 4, 2, 1, mint)
    for (let i = 0; i < 2; i++) {
      const wave = (t / 155 + i * 3) % 6
      rect(x + 3 + i * 3 + round(Math.sin(wave)), y - 2 - wave, 1, 2, white)
    }
    return { x: x - 2, y: y + 5 }
  }
  // An open pocket notebook with a page curling over its spine.
  const x = 31
  const y = 30 + round(Math.cos(t / 320))
  box(x - 1, y, 20, 11, jade)
  for (const offset of [0, 9]) {
    rect(x + offset, y, 8, 9, '#ffe5ae')
    rect(x + offset + 1, y + 2, 5, 1, '#b98363')
    rect(x + offset + 1, y + 5, 4, 1, '#b98363')
  }
  const flip = Math.min(1, (t % 1490) / 630)
  const edge = x + 8 + round(8 * Math.cos(Math.PI * flip))
  const lift = round(4 * Math.sin(Math.PI * flip))
  if (lift) {
    for (let i = 0; i < 8; i++) line(x + 8, y + i, edge, y + i - lift, 0, white)
    line(edge, y - lift, edge, y + 7 - lift, 0, '#daab76')
  }
  ball(x + 17, y + 7, 2, 2, light)
  return { x, y: y + 7 }
}

function shoulders(
  d: Brush,
  id: number,
  side: boolean,
  back: boolean,
  pose: Pose,
  phase: number,
  pass: ReturnType<typeof passGesture>,
) {
  const { action, time: t, activity } = pose
  const { line, box, ball, rect, oval } = d
  const [shade, fabric, shine, paw] = coat[id]
  const moving = action === 'walk'
  const work = action === 'work'
  const sweep = Math.sin(t / 127)
  const drawing = activity === 'drawing'
  const scanning = ['reading', 'thinking', 'reviewing'].includes(activity)
  let x = side ? 26 : 34,
    y = 37
  if (moving) {
    x = side ? 24 - round(7 * Math.cos(phase)) : 34
    y = 36 + round(Math.sin(phase) * 2)
  }
  if (work) {
    x = 39 + round(sweep * (drawing ? 4 : 2))
    y = 26 + round(2 * Math.cos(t / (drawing ? 142 : 72)))
    if (scanning) {
      x = 34 + round(2 * Math.sin(t / 377))
      y = 28 + round(3 * Math.cos(t / 380))
    }
    if (activity === 'mixing' || activity === 'filming') {
      x = 39 + round(4 * Math.sin(t / 255))
      y = 27 + round(3 * Math.cos(t / 175))
    }
  }
  if (pass) {
    x = pass.x
    y = pass.y
  }
  function arm(u: number, v: number, near: boolean) {
    const joint = side ? 24 : near ? 31 : 17
    const elbow = round((u + joint) / 2) + (side ? -1 : near ? 2 : -2)
    const ey = round((v + 31) / 2) + 3
    for (const [r, col] of [
      [3, ink],
      [2, near ? fabric : shade],
    ] as const) {
      line(joint, 31, elbow, ey, r, col)
      line(elbow, ey, u, v, r, col)
    }
    if (near) rect(elbow - 1, ey - 2, 3, 1, shine)
    ball(u, v, 3, 3, paw)
    rect(u - 1, v - 1, 2, 1, white)
  }
  if (side) {
    if (work) arm(39, 27 + round(sweep * 2), false)
    else arm(24 + round(Math.cos(phase) * 7), 36, false)
  }
  ball(24, 34, side ? 8 : 10, 8, shade)
  oval(24, 34, side ? 7 : 9, 6, fabric)
  box(side ? 18 : 16, 35, side ? 13 : 17, 7, shade)
  rect(side ? 19 : 17, 35, side ? 11 : 15, 4, fabric)
  if (!side && !pass) arm(14, 36 + round(-Math.sin(phase) * 2), false)
  if (id === 2) {
    box(15, 28, 19, 5, jade)
    rect(17, 29, 13, 1, mint)
    line(18, 30, side ? 11 : 17, 36, 2, ink)
    line(18, 30, side ? 11 : 17, 36, 1, jade)
  }
  if (id === 0) {
    for (const j of [20, 28]) {
      rect(j, 29, 2, 7, shade)
      rect(j, 33, 2, 2, gold)
    }
    if (back) {
      line(18, 31, 29, 39, 0, white)
      line(29, 31, 18, 39, 0, white)
    }
  }
  if (id === 1) {
    line(17, 30, 24, 37, 1, ink)
    line(30, 30, 24, 37, 1, ink)
    if (!back && !side) {
      box(17, 32, 14, 9, '#403954')
      ball(24, 36, 4, 4, '#60baf0')
      rect(24, 34, 2, 2, white)
    } else {
      box(15, 33, 13, 8, '#62453d')
      rect(19, 36, 3, 2, gold)
    }
  }
  if (id === 3) {
    rect(23, 30, 2, 10, shade)
    rect(21, 30, 1, 5, white)
    rect(26, 30, 1, 5, white)
  }
  if (back) return
  if (pass && !side) arm(48 - pass.x, pass.y, false)
  if (pass?.glint && action === 'give') {
    const r = pass.glint
    for (const center of side ? [48] : [0, 48]) {
      rect(center - r, 14, 2 * r + 1, 1, white)
      rect(center, 14 - r, 1, 2 * r + 1, white)
      rect(center - 1, 13, 3, 3, gold)
    }
  }
  if (drawing && work) {
    const tipX = x + 5 + round(Math.sin(t / 90) * 4),
      tipY = y - 9 + round(sweep * 3)
    line(x - 1, y + 3, tipX, tipY, 1, ink)
    line(x - 1, y + 3, tipX, tipY, 0, '#e49237')
    ball(tipX, tipY, 2, 3, sweep > 0 ? '#359ecb' : gold)
  }
  if (action === 'coffee' || action === 'browse') {
    const grip = breakProp(d, pose)
    arm(grip.x, grip.y, true)
  } else arm(x, y, true)
}
export function paintActor(canvas: HTMLCanvasElement, id: number, pose: Pose, clock: number) {
  const g = canvas.getContext('2d')
  if (!g) return
  g.setTransform(1, 0, 0, 1, 0, 0)
  g.clearRect(0, 0, 80, 64)
  const facing = pose.face,
    side = facing === 'east' || facing === 'west',
    back = facing === 'north'
  const moving = pose.action === 'walk',
    working = pose.action === 'work'
  const t = pose.time,
    local = clock + id * 719
  const pass = passGesture(pose)
  const phase = moving ? (t / (STEP * 4)) * twopi : Math.PI / 2
  // Feet and tail are independent of the shoulder/head arcs.
  const settle = pass
    ? 0
    : moving
      ? round(1.2 * Math.sin(phase * 2))
      : working
        ? round(Math.cos(t / 120))
        : round(0.54 * Math.sin(local / 482))
  const lean = working ? 1 + round(Math.sin(t / 226)) : (pass?.lean ?? 0)
  const blink = (local + 1000) % 3610 < 118 || (pose.action === 'coffee' && t > 840 && t < 1300)
  g.translate(16, 12)
  if (facing === 'west') {
    g.translate(48, 0)
    g.scale(-1, 1)
  }
  const d = brush(g)
  if (!back) tail(d, id, side, back, local, moving)
  feet(d, id, side, back, phase, moving)
  g.translate(0, settle)
  if (side) {
    g.save()
    g.translate(lean, -2 + (pose.action === 'browse' ? 2 : (pass?.nod ?? 0)))
    head(g, d, id, side, back, blink)
    g.restore()
    shoulders(d, id, side, back, pose, phase, pass)
  } else {
    shoulders(d, id, side, back, pose, phase, pass)
    head(g, d, id, side, back, blink)
    if (back) tail(d, id, side, true, local, moving)
  }
}
