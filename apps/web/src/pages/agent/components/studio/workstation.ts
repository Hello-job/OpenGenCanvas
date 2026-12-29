import type { Activity } from '../../utils/studio-activity'
import { brush } from './pixel-actor'

// No thumbnails or document data. A light and an abstract instrument respond to the task.
export function paintStation(
  canvas: HTMLCanvasElement,
  slot: number,
  activity: Activity,
  working: boolean,
  time: number,
) {
  const g = canvas.getContext('2d')
  if (!g) return
  g.clearRect(0, 0, 100, 66)
  const { box, rect, ball, line, poly } = brush(g)
  const dark = '#322137',
    oak = '#b36236',
    sun = '#ffc676',
    metal = '#5a5774',
    paper = '#fff1bf'
  const tint = ['#7ed8ff', '#ff9890', '#8ce7c5'][slot]
  const beat = Math.floor(time / 155)
  rect(8, 57, 86, 7, '#6c2d2d55')
  for (const x of [10, 84]) {
    box(x, 45, 6, 18, oak)
    rect(x + 1, 52, 2, 9, sun)
  }
  box(8, 44, 83, 11, '#874129')
  poly(dark, [
    [11, 27],
    [89, 27],
    [96, 46],
    [96, 52],
    [4, 52],
    [4, 46],
  ])
  poly('#ec9450', [
    [12, 29],
    [88, 29],
    [94, 46],
    [6, 46],
  ])
  rect(6, 46, 88, 4, oak)
  rect(6, 46, 88, 2, sun)
  for (const y of [33, 40, 44]) rect(12, y, 76, 1, '#d47943')
  rect(13, 50, 74, 1, '#6a3230')
  // Display, metal stand and keyboard
  box(40, 32, 21, 5, metal)
  box(47, 26, 8, 9, metal)
  box(28, 5, 46, 27, metal)
  rect(30, 6, 42, 1, '#aea5b4')
  box(30, 8, 42, 21, '#182239')
  rect(68, 29, 2, 1, working ? '#9df498' : '#85768b')
  if (working) {
    rect(31, 9, 40, 2, '#395068')
    for (let i = 0; i < 3; i++) rect(33 + i * 3, 9, 2, 1, [tint, paper, '#e1797a'][i])
    if (['mixing', 'filming'].includes(activity)) {
      for (let i = 0; i < 11; i++) {
        const h = Math.round(7 + 5 * Math.sin(time / 188 + i * 4))
        rect(34 + i * 3, 26 - h, 2, h, tint)
        rect(34 + i * 3, 25 - h, 2, 1, paper)
      }
    } else if (['thinking', 'reviewing'].includes(activity)) {
      for (let i = 0; i < 3; i++) ball(44 + i * 7, 19 - (beat % 4 === i ? 2 : 0), 2, 2, tint)
    } else {
      for (let i = 0; i < 5; i++) {
        const width = 6 + ((i * 13 + slot * 4) % 21)
        const drawn = i === 4 ? 2 + (beat % 23) : width
        rect(34, 13 + i * 3, 2, 1, metal)
        rect(38, 13 + i * 3, drawn, 1, i % 2 ? tint : paper)
        if (i === 4 && beat % 4 < 3) rect(39 + drawn, 12 + i * 3, 1, 3, 'white')
      }
    }
  } else {
    rect(34, 11, 11, 1, '#38405a')
    rect(33, 12, 5, 1, '#38405a')
  }
  box(35, 37, 30, 8, metal)
  for (let i = 0; i < 9; i++)
    for (let j = 0; j < 2; j++) rect(37 + i * 3, 38 + j * 2, 2, 1, '#c4bdda')
  rect(43, 42, 12, 1, paper)
  ball(69, 41, 3, 4, '#d9deeb')
  // Pivoting desk lamp
  const enamel = ['#2ea398', '#db4754', '#6c68b6'][slot]
  ball(16, 36, 7, 3, enamel)
  for (const [radius, c] of [
    [2, dark],
    [1, '#c57650'],
  ] as const) {
    line(16, 34, 10, 20, radius, c)
    line(10, 20, 21, 11, radius, c)
  }
  ball(10, 20, 3, 3, enamel)
  ball(22, 12, 6, 6, enamel)
  line(18, 17, 26, 10, 2, dark)
  line(18, 17, 26, 10, 1, enamel)
  if (working) {
    poly('#fff49350', [
      [20, 19],
      [28, 12],
      [38, 30],
      [26, 35],
    ])
    line(21, 18, 27, 13, 1, '#fffacf')
  }
  // Personal touches stay independent of generated media.
  if (slot === 1) {
    box(77, 27, 10, 10, '#e79864')
    for (const [x, y] of [
      [76, 23],
      [80, 19],
      [86, 22],
      [82, 25],
    ])
      ball(x, y, 4, 5, '#4fa363')
    rect(78, 28, 8, 2, paper)
  } else {
    ball(87, 34, 4, 4, paper)
    box(76, 29, 10, 11, paper)
    ball(81, 29, 5, 2, '#844031')
    rect(78, 34, 6, 2, enamel)
    if (working)
      for (let i = 0; i < 3; i++) rect(79 + i * 2, 24 - ((beat + 4 * i) % 12), 2, 3, '#fffce1bb')
  }
}
