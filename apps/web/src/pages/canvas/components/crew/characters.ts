import * as T from 'three'
import { paints } from './painting'
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js'

type Point = [number, number, number]
type Paint = string | T.Material
const { sin, cos, PI: pi } = Math
const warm = '#fff1db',
  milk = '#fff5e3',
  black = '#171923',
  ink = '#10121a',
  black2 = '#303442',
  metal = '#81828a',
  edge = '#434953',
  gold = '#ffb12c',
  navy = '#164476',
  blue = '#2368c8',
  green = '#76b494',
  live = '#ff533a'
const vertical = new T.Vector3(0, 1, 0)
const axis = new T.Vector3()
export function fit(segment: T.Mesh, a: T.Vector3, b: T.Vector3) {
  segment.position.copy(a).lerp(b, 0.5)
  segment.scale.y = a.distanceTo(b)
  segment.quaternion.setFromUnitVectors(vertical, axis.subVectors(b, a).normalize())
}

function place<O extends T.Object3D>(p: T.Object3D, o: O, x = 0, y = 0, z = 0) {
  o.position.set(x, y, z)
  p.add(o)
  return o
}
function group(p: T.Object3D, x = 0, y = 0, z = 0) {
  return place(p, new T.Group(), x, y, z)
}

function texture(w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  const ctx = canvas.getContext('2d')
  if (ctx) paint(ctx)
  const t = new T.CanvasTexture(canvas)
  t.colorSpace = T.SRGBColorSpace
  return t
}
function plane(p: T.Group, map: T.Texture, x: number, y: number, z: number, w: number, h: number) {
  return place(
    p,
    new T.Mesh(
      new T.PlaneGeometry(w, h),
      new T.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
    ),
    x,
    y,
    z,
  )
}

export type Actor = ReturnType<typeof createCrew>[number]

// Keep all shared geometry and materials scoped to this editor's scene.
export function createCrew(scene: T.Scene) {
  const materials = new Map<string, T.Material>()
  const shapes = new Map<string, T.BufferGeometry>()
  function material(c: Paint, s = 0) {
    if (typeof c != 'string') return c
    const key = c + s
    const previous = materials.get(key)
    if (previous) return previous
    const result = new T.MeshPhongMaterial({
      color: c,
      shininess: s || 18,
      specular: s ? 0x5a5751 : 0x121212,
    })
    materials.set(key, result)
    return result
  }
  function lit(color: string) {
    return new T.MeshBasicMaterial({ color })
  }
  function geometry(key: string, build: () => T.BufferGeometry) {
    const previous = shapes.get(key)
    if (previous) return previous
    const result = build()
    shapes.set(key, result)
    return result
  }
  function shape(p: T.Group, g: T.BufferGeometry, c: Paint, x: number, y: number, z: number) {
    return place(p, new T.Mesh(g, material(c)), x, y, z)
  }
  function ball(p: T.Group, c: Paint, x: number, y: number, z: number, a: number, b = a, d = a) {
    const large = a > 0.25
    const sphere = geometry(
      large ? 'head' : 'detail',
      () => new T.SphereGeometry(1, large ? 28 : 12, large ? 18 : 8),
    )
    const o = shape(p, sphere, c, x, y, z)
    o.scale.set(a, b, d)
    return o
  }
  function box(
    p: T.Group,
    c: Paint,
    x: number,
    y: number,
    z: number,
    w: number,
    h: number,
    d: number,
    r = 0,
  ) {
    const g = geometry(r ? ['r', w, h, d, r].join('/') : 'cube', () =>
      r ? new RoundedBoxGeometry(w, h, d, 1, r) : new T.BoxGeometry(),
    )
    const o = shape(p, g, c, x, y, z)
    if (!r) o.scale.set(w, h, d)
    return o
  }
  function cylinder(
    p: T.Group,
    c: Paint,
    x: number,
    y: number,
    z: number,
    t: number,
    b: number,
    h: number,
    axis = 'y',
  ) {
    const o = shape(
      p,
      geometry(
        'c' + t + ':' + b + ':' + h,
        () => new T.CylinderGeometry(t, b, h, t > 0.18 ? 24 : 12),
      ),
      c,
      x,
      y,
      z,
    )
    if (axis === 'z') o.rotation.x = pi / 2
    if (axis === 'x') o.rotation.z = -pi / 2
    return o
  }
  function rod(p: T.Group, c: Paint, a: Point, b: Point, r: number, r2 = r) {
    fit(cylinder(p, c, 0, 0, 0, r2, r, 1), new T.Vector3(...a), new T.Vector3(...b))
  }
  function line(p: T.Group, c: Paint, points: Point[], r: number) {
    const curve = new T.CatmullRomCurve3(points.map((a) => new T.Vector3(...a)))
    return shape(p, new T.TubeGeometry(curve, Math.max(12, points.length * 2), r, 5), c, 0, 0, 0)
  }
  function ring(p: T.Group, c: Paint, x: number, y: number, z: number, r: number, h: number) {
    return shape(p, new T.TorusGeometry(r, h, 7, 24), c, x, y, z)
  }
  // The knitted cap uses two draw calls for all its ribs and stitches.
  function repeat(
    p: T.Group,
    g: T.BufferGeometry,
    c: Paint,
    count: number,
    pose: (part: T.Object3D, angle: number) => void,
  ) {
    const parts = new T.InstancedMesh(g, material(c), count)
    const part = new T.Object3D()
    for (let i = 0; i < count; i++) {
      pose(part, (i * 2 * pi) / count)
      part.updateMatrix()
      parts.setMatrixAt(i, part.matrix)
    }
    p.add(parts)
  }
  const shadowTex = texture(96, 96, (g) => {
    const grd = g.createRadialGradient(48, 48, 2, 48, 48, 47)
    grd.addColorStop(0, '#000e')
    grd.addColorStop(0.55, '#0006')
    grd.addColorStop(1, '#0000')
    g.fillStyle = grd
    g.fillRect(0, 0, 96, 96)
  })
  const dotLight = lit('#fffcf2')
  const led = lit(live),
    chrome = material('#6e757d', 42)
  function camera(p: T.Group) {
    const unit = group(p)
    box(unit, black, 0, 0, 0, 0.59, 0.39, 0.34, 0.055)
    box(unit, black2, -0.256, -0.02, 0.149, 0.146, 0.356, 0.142, 0.045)
    box(unit, black2, 0, 0.23, 0, 0.244, 0.121, 0.212, 0.025)
    box(unit, ink, 0, 0.006, -0.179, 0.428, 0.267, 0.018, 0.009)
    box(unit, '#21383d', 0, 0.006, -0.19, 0.372, 0.224, 0.008)
    cylinder(unit, metal, -0.192, 0.207, 0.034, 0.066, 0.064, 0.064)
    cylinder(unit, ink, 0.209, 0.215, 0.054, 0.067, 0.064, 0.061)
    ball(unit, led, -0.23, 0.121, 0.22, 0.018)
    const lens = group(unit, 0.042, 0, 0.155)
    for (const [z, r, c] of [
      [0.01, 0.182, metal],
      [0.05, 0.19, ink],
      [0.102, 0.17, black2],
      [0.151, 0.18, black],
      [0.175, 0.173, '#da623e'],
      [0.219, 0.175, ink],
      [0.243, 0.151, '#273650'],
      [0.25, 0.125, ink],
      [0.255, 0.085, '#2c5271'],
    ] as const)
      cylinder(lens, c, 0, 0, z, r, r, 0.041, 'z')
    ball(lens, material('#18293f', 70), 0, 0, 0.265, 0.084, 0.084, 0.03)
    ball(lens, lit('#a8dfe9'), -0.026, 0.023, 0.295, 0.015)
    return unit
  }
  function megaphone(p: T.Group) {
    const unit = group(p)
    cylinder(unit, '#cf3324', 0, 0, -0.084, 0.134, 0.11, 0.201, 'z')
    cylinder(unit, milk, 0, 0, 0.113, 0.244, 0.124, 0.27, 'z')
    cylinder(unit, '#bda68a', 0, 0, 0.251, 0.225, 0.228, 0.018, 'z')
    ring(unit, milk, 0, 0, 0.265, 0.233, 0.019)
    cylinder(unit, '#d54732', 0, 0, 0.26, 0.077, 0.068, 0.023, 'z')
    box(unit, '#962817', 0, -0.168, -0.06, 0.106, 0.201, 0.097, 0.029).rotation.x = 0.31
    return unit
  }
  function clapboard(p: T.Group) {
    const unit = group(p)
    box(unit, '#21232a', 0, -0.034, 0, 0.785, 0.486, 0.066, 0.026)
    const map = texture(360, 216, (ctx) => {
      ctx.strokeStyle = '#f7f5e5'
      ctx.lineWidth = 3
      ctx.strokeRect(9, 9, 342, 198)
      ctx.strokeRect(9, 9, 342, 51)
      ctx.strokeRect(131, 60, 113, 147)
      ctx.fillStyle = '#f9f4e9'
      ctx.font = 'bold 34px Helvetica Neue, sans-serif'
      ctx.textAlign = 'center'
      ctx.fillText('M E R A', 180, 48)
      ctx.font = 'bold 22px Helvetica Neue, sans-serif'
      ;['SCENE', 'TAKE', 'ROLL'].forEach((t, i) => ctx.fillText(t, 69 + 114 * i, 94))
      ctx.font = 'bold 75px Helvetica Neue, sans-serif'
      ;['02', '1', 'A'].forEach((t, i) => ctx.fillText(t, 69 + 114 * i, 182))
    })
    plane(unit, map, 0, -0.036, 0.034, 0.757, 0.463)
    const bar = group(unit, -0.382, 0.309, 0.005)
    for (let i = 0; i <= 1; i++) {
      const g = i ? bar : group(unit, -0.382, 0.217, 0.005)
      box(g, ink, 0.382, 0, 0, 0.793, 0.091, 0.074, 0.008)
      for (let j = 0; j < 5; j++)
        box(g, '#fffef5', 0.091 + j * 0.145, 0, 0, 0.072, 0.086, 0.077).rotation.z = i
          ? -0.41
          : 0.41
    }
    box(unit, edge, -0.346, 0.222, 0.052, 0.113, 0.202, 0.02, 0.012)
    cylinder(unit, chrome, -0.378, 0.304, 0.071, 0.022, 0.022, 0.024, 'z')
    const snap = group(unit, 0.425, 0.315, 0.12)
    const glint = lit('#ffca5c')
    for (const a of [-0.19, 0.43, 1.103]) {
      rod(
        snap,
        glint,
        [0.17 * cos(a), 0.17 * sin(a), 0],
        [0.416 * cos(a), 0.416 * sin(a), 0],
        0.024,
        0.013,
      )
    }
    return { unit, bar, snap }
  }
  function painter(rig: T.Group, id: number) {
    const p = paints[id],
      amber = material('#b67d38', 28)
    const plank = group(rig)
    for (const sign of [-1, 1]) {
      box(plank, '#383737', sign * 1.085, -0.05, 0.015, 0.137, 0.22, 0.9, 0.032)
      ball(plank, amber, sign * 1.085, -0.052, 0.474, 0.034)
    }
    for (let i = -1; i <= 1; i++)
      box(plank, i === 1 ? '#b57942' : '#e4a161', 0, -0.063, i * 0.272, 2.46, 0.142, 0.268, 0.029)
    box(plank, '#6f4027', 0, -0.158, 0.014, 2.3, 0.048, 0.722, 0.014)
    const pot = group(plank, -0.763 * p.side, 0.003, 0.075)
    cylinder(pot, metal, 0, 0.211, 0, 0.262, 0.213, 0.407)
    cylinder(pot, p.ink, 0, 0.21, 0, 0.255, 0.215, 0.31)
    cylinder(pot, chrome, 0, 0.41, 0, 0.273, 0.266, 0.054)
    cylinder(pot, p.paint, 0, 0.442, 0, 0.245, 0.244, 0.028)
    for (let j = 0; j < 3; j++) {
      const len = [0.135, 0.063, 0.104][j],
        x = (j - 1) * 0.112
      ball(pot, p.paint, x, 0.423 - len / 2, 0.252 - Math.abs(x) * 0.21, 0.041, len * 0.68, 0.033)
    }
    line(
      pot,
      chrome,
      [
        [-0.25, 0.345, 0],
        [-0.196, 0.563, 0],
        [0, 0.62, 0],
        [0.196, 0.563, 0],
        [0.25, 0.345, 0],
      ],
      0.014,
    )
    // Local +Y along the brush handle, head at 1.0. The hand and tip define the pose.
    const tool = group(rig),
      grip = group(tool),
      roller = group(rig)
    const wood = material('#9c502a', 27),
      steel = material('#cec3a8', 40)
    cylinder(grip, wood, 0, 0.238, 0, 0.057, 0.043, 0.912)
    cylinder(grip, p.ink, 0, -0.08, 0, 0.061, 0.046, 0.319)
    ball(grip, amber, 0, -0.235, 0, 0.048)
    if (id === 0) {
      cylinder(grip, chrome, 0, 0.675, 0, 0.024, 0.025, 0.64)
      cylinder(grip, steel, 0, 0.5, 0, 0.071, 0.067, 0.084)
      cylinder(roller, p.paint, 0, 0, 0, 0.173, 0.173, 1.34)
      for (let s of [-1, 1]) {
        cylinder(roller, p.ink, 0, s * 0.665, 0, 0.17, 0.17, 0.087)
        cylinder(roller, steel, 0, s * 0.719, 0, 0.082, 0.082, 0.035)
      }
      for (let j = 0; j < 9; j++)
        cylinder(roller, j % 2 ? '#51a6e8' : '#469bd8', 0, (j - 4) * 0.148, 0, 0.176, 0.176, 0.019)
      line(
        roller,
        chrome,
        [
          [0, -0.72, 0],
          [0, -0.776, 0.14],
          [-0.168, -0.766, 0.249],
          [-0.211, -0.182, 0.237],
          [0, 0, 0.063],
        ],
        0.026,
      )
    } else {
      cylinder(grip, steel, 0, 0.608, 0, 0.124, 0.074, 0.222)
      for (let j = 0; j < 2; j++)
        cylinder(grip, amber, 0, 0.521 + 0.115 * j, 0, 0.106 + j * 0.016, 0.095 + j * 0.016, 0.031)
      if (id === 1) {
        ball(grip, '#633a23', 0, 0.825, 0, 0.192, 0.24, 0.15)
        ball(grip, p.ink, 0, 0.884, 0, 0.192, 0.195, 0.153)
        cylinder(grip, p.paint, 0, 0.974, 0, 0.073, 0.196, 0.22)
        ball(grip, p.paint, 0, 1.086, 0, 0.073, 0.061, 0.068)
      } else {
        box(grip, steel, 0, 0.66, 0, 0.497, 0.181, 0.141, 0.034)
        box(grip, '#b76b30', 0, 0.846, 0, 0.503, 0.267, 0.127, 0.014)
        for (let i = -6; i <= 6; i++) {
          const h = 0.163 + 0.061 * cos(2 * i)
          box(grip, i % 3 ? p.paint : '#ffd055', i * 0.04, 0.973, 0, 0.042, h, 0.143, 0.014)
        }
      }
    }

    plank.rotation.x = 0.15
    return { plank, tool, roller }
  }
  function person(id: number) {
    const photographer = id === 0,
      director = id === 1
    const rig = group(scene)
    const root = group(rig),
      turn = group(root),
      hip = group(turn, 0, 0.67, 0),
      body = group(hip),
      head = group(body, 0, 0.715, 0)

    const coat = photographer ? '#213d61' : director ? '#20202a' : '#507760',
      pants = photographer ? '#234575' : director ? '#ad805a' : '#384053',
      shoe = photographer ? '#e8e6dd' : '#2b2623'
    const boot = photographer ? '#fdf9eb' : director ? '#533c2a' : '#232833'
    ball(hip, pants, 0, 0.02, 0, 0.339, 0.18, 0.265)
    box(body, coat, 0, 0.385, 0, 0.712, 0.735, 0.56, 0.19)
    box(
      body,
      director ? '#151620' : photographer ? '#273951' : '#3a5346',
      0,
      0.138,
      0,
      0.712,
      0.13,
      0.562,
      0.06,
    )
    if (!director) {
      for (const s of [-1, 1]) {
        for (let j = 0; j < 3; j++)
          box(
            body,
            j === 1 ? coat : photographer ? '#284970' : '#578166',
            s * 0.18,
            0.278 + j * 0.166,
            0.04,
            0.352,
            0.212,
            0.54,
            0.08,
          )
        box(
          body,
          photographer ? '#183354' : '#365847',
          s * 0.197,
          0.25,
          0.323,
          0.21,
          0.18,
          0.038,
          0.022,
        )
        box(body, coat, s * 0.197, 0.298, 0.35, 0.214, 0.072, 0.028, 0.014)
        ball(body, metal, s * 0.197, 0.293, 0.37, 0.014)
      }
      box(body, '#b0afa1', 0, 0.365, 0.307, 0.016, 0.52, 0.017)
      box(body, '#d9d9c6', 0, 0.54, 0.328, 0.041, 0.071, 0.02, 0.006)
      box(body, '#e7cf9b', 0.187, 0.513, 0.318, 0.122, 0.054, 0.018, 0.008)
      box(body, '#182024', 0.185, 0.514, 0.335, 0.067, 0.013, 0.008)
    }
    if (photographer) {
      line(
        body,
        '#523829',
        [
          [0.23, 0.72, 0.02],
          [0.24, 0.66, 0.25],
          [0.055, 0.437, 0.341],
          [-0.25, 0.17, 0.32],
          [-0.385, 0.078, 0.09],
        ],
        0.037,
      )
      box(body, '#574334', -0.368, 0.102, -0.077, 0.217, 0.327, 0.4, 0.05)
      box(body, '#784c31', -0.47, 0.159, -0.073, 0.037, 0.15, 0.39, 0.024)
      box(body, '#b79359', -0.493, 0.111, -0.073, 0.02, 0.06, 0.065, 0.007)
    }
    const tail = group(body, -0.25, 0.68, -0.17)
    if (director) {
      for (let j = 0; j < 2; j++)
        ball(
          body,
          j ? '#ffb72f' : '#dc7313',
          0,
          0.674 + j * 0.09,
          0.02,
          0.407,
          0.126,
          0.354,
        ).rotation.z = j ? 0.1 : -0.121
      ball(body, '#f39e20', -0.264, 0.64, 0.185, 0.131, 0.114, 0.124)
      box(tail, gold, -0.11, -0.269, 0, 0.192, 0.626, 0.061, 0.028).rotation.z = -0.29
      for (let j = 0; j < 7; j++)
        rod(
          tail,
          '#ffc558',
          [-0.28 + 0.027 * j, -0.546, 0],
          [-0.305 + 0.027 * j, -0.665, 0.012],
          0.01,
        )
    }
    // Head, curved smile, two small highlights, headgear specific to each craft
    ball(head, warm, 0, 0.467, 0, 0.566, 0.507, 0.527)
    const eyes: T.Group[] = []
    for (const s of [-1, 1]) {
      const eye = group(head, s * 0.196, 0.423, 0.492)
      eye.rotation.y = s * 0.32
      eyes.push(eye)
      ball(eye, material('#170f0e', 58), 0, 0, 0, 0.051, 0.07, 0.036)
      ball(eye, dotLight, -0.013, 0.028, 0.033, 0.011)
      ball(head, '#ffbe9e', s * 0.309, 0.342, 0.422, 0.054, 0.025, 0.013).rotation.y = s * 0.6
    }
    line(
      head,
      '#39231c',
      [
        [-0.076, 0.329, 0.499],
        [-0.052, 0.302, 0.5],
        [0, 0.29, 0.498],
        [0.052, 0.302, 0.5],
        [0.076, 0.329, 0.499],
      ],
      0.0145,
    )
    const hat = group(head, 0, 0.583, 0)
    if (photographer) {
      hat.rotation.z = 0.07
      ball(hat, blue, 0, 0.074, -0.025, 0.602, 0.44, 0.574)
      cylinder(hat, '#1857ab', 0, 0.035, -0.02, 0.598, 0.602, 0.098).scale.z = 0.958
      ball(hat, '#174b9d', 0, 0.007, -0.6, 0.474, 0.052, 0.335)
      box(hat, '#122f5d', 0, 0.08, 0.552, 0.287, 0.133, 0.041, 0.058)
      box(hat, '#397cda', 0.019, 0.04, 0.588, 0.302, 0.057, 0.037, 0.012)
      for (let j = -2; j <= 2; j++) ball(hat, navy, 0.05 * j, 0.04, 0.606, 0.01)
      ball(hat, '#2764bd', 0, 0.516, 0, 0.053, 0.036, 0.053)
      for (let j = 0; j < 6; j++) {
        const ang = (j * pi) / 3 + pi / 6
        line(
          hat,
          '#1b5bac',
          Array.from({ length: 9 }, (_, i) => {
            const a = (i * pi) / 16
            return [
              0.602 * cos(a) * cos(ang),
              0.076 + 0.44 * sin(a),
              -0.025 + 0.575 * cos(a) * sin(ang),
            ]
          }),
          0.007,
        )
      }
    } else if (director) {
      hat.rotation.z = 0.108
      ball(hat, '#a45715', 0, 0.082, -0.006, 0.563, 0.151, 0.571)
      ball(hat, gold, 0.045, 0.231, -0.014, 0.625, 0.305, 0.635)
      ball(hat, '#da7718', 0.123, 0.536, 0, 0.049, 0.043, 0.052)
      const hp = group(head, 0, 0.513, -0.074)
      line(
        hp,
        black,
        Array.from({ length: 17 }, (_, i) => [
          0.632 * cos((i * pi) / 16),
          0.687 * sin((i * pi) / 16),
          0,
        ]),
        0.043,
      )
      for (const s of [-1, 1]) {
        cylinder(hp, black, s * 0.55, -0.02, 0, 0.221, 0.23, 0.138, 'x')
        cylinder(hp, edge, s * 0.644, -0.02, 0, 0.19, 0.19, 0.062, 'x')
        cylinder(hp, black2, s * 0.686, -0.02, 0, 0.164, 0.164, 0.055, 'x')
        cylinder(hp, '#171922', s * 0.72, -0.02, 0, 0.116, 0.116, 0.02, 'x')
        cylinder(hp, '#bd934e', s * 0.731, -0.02, 0, 0.038, 0.038, 0.01, 'x')
      }
    } else {
      hat.rotation.z = -0.106
      ball(hat, green, 0, 0.099, -0.022, 0.61, 0.49, 0.575)
      const rib = new T.TubeGeometry(
        new T.CatmullRomCurve3(
          Array.from({ length: 7 }, (_, i) => {
            const t = (i * 1.48) / 6
            return new T.Vector3(0.597 * cos(t), 0.11 + 0.475 * sin(t), 0)
          }),
        ),
        16,
        0.0185,
        5,
      )
      repeat(hat, rib, '#8abe9e', 38, (part, angle) => {
        part.position.z = -0.022
        part.rotation.y = -angle
      })
      cylinder(hat, '#6ca68d', 0, 0.074, -0.018, 0.624, 0.614, 0.212).scale.z = 0.963
      repeat(hat, new T.SphereGeometry(1, 10, 7), '#91c4a5', 54, (part, angle) => {
        part.position.set(0.603 * cos(angle), 0.077, -0.018 + 0.581 * sin(angle))
        part.scale.set(0.036, 0.126, 0.036)
      })
      box(hat, '#d4b793', 0.253, 0.083, 0.542, 0.133, 0.124, 0.034, 0.013).rotation.y = 0.444
      ball(hat, '#7bb097', 0, 0.561, -0.04, 0.082, 0.05, 0.069)
    }
    const feet = [],
      arms = []
    for (const s of [-1, 1]) {
      const thigh = group(hip, s * 0.183, 0, 0),
        knee = group(thigh, 0, -0.28, 0),
        ankle = group(knee, 0, -0.266, 0)
      cylinder(thigh, pants, 0, -0.136, 0, 0.169, 0.146, 0.28)
      ball(knee, pants, 0, 0, 0, 0.151)
      cylinder(knee, pants, 0, -0.114, 0, 0.154, 0.13, 0.226)
      cylinder(
        knee,
        photographer ? '#345b87' : director ? '#9c7051' : '#2b3240',
        0,
        -0.18,
        0,
        0.154,
        0.15,
        0.084,
      )
      box(ankle, boot, 0, -0.066, 0.062, 0.325, 0.106, 0.485, 0.049)
      box(ankle, shoe, 0, 0.018, 0.06, 0.319, 0.196, 0.478, 0.088)
      for (let j = 0; j < 2; j++)
        box(
          ankle,
          photographer ? '#b7bdca' : '#695a49',
          0,
          0.111,
          0.082 + j * 0.065,
          0.16,
          0.016,
          0.019,
          0.007,
        )
      feet.push({ s, thigh, knee, ankle })
      const arm = group(body, s * 0.326, 0.559, 0),
        elbow = group(arm),
        hand = group(arm)
      const cloth = director ? '#26232a' : milk
      ball(arm, cloth, 0, 0, 0, 0.128)
      const upper = cylinder(arm, cloth, 0, 0, 0, 0.116, 0.128, 1)
      ball(elbow, cloth, 0, 0, 0, 0.116)
      const lower = cylinder(arm, cloth, 0, 0, 0, 0.094, 0.117, 1)
      ball(hand, warm, 0, 0, 0, 0.12, 0.127, 0.117)
      ball(hand, warm, -s * 0.072, 0.048, 0.052, 0.061)
      arms.push({ s, arm, elbow, hand, upper, lower })
    }
    const shadow = plane(root, shadowTex, 0, 0, -0.48, 1.56, 0.21)
    const slate = id === 2 ? clapboard(body) : undefined
    const prop = slate?.unit ?? (photographer ? camera(body) : megaphone(body))
    if (photographer) {
      prop.position.set(0, 0.362, 0.48)
      prop.rotation.set(0.15, -0.147, -0.071)
    } else if (director) {
      prop.position.set(-0.446, 0.083, 0.41)
      prop.rotation.set(0.92, -0.72, -0.133)
    } else {
      prop.position.set(0, 0.278, 0.438)
      prop.rotation.set(-0.147, -0.036, 0.067)
    }
    root.rotation.x = 0.119
    return {
      id,
      rig,
      painting: painter(rig, id),
      root,
      turn,
      hip,
      body,
      head,
      tail,
      eyes,
      arms,
      feet,
      shadow,
      prop,
      slate,
    }
  }
  return [0, 1, 2].map(person)
}
