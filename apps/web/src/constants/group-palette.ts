// Fixed swatches and normalized geometry measured from the reference preview.
const outer = [
  ['#5f2d24', '栗色'],
  ['#ff7850', '珊瑚色'],
  ['#febb34', '琥珀色'],
  ['#b6e833', '青柠色'],
  ['#31ef54', '绿色'],
  ['#0df1b7', '薄荷色'],
  ['#20c6eb', '青色'],
  ['#4685fe', '蓝色'],
  ['#8351fc', '紫罗兰色'],
  ['#e043e3', '紫色'],
  ['#ff44a1', '品红色'],
  ['#ff4d63', '红色'],
] as const
const inner = [
  ['#d6d7d9', '灰色'],
  ['#faf6d2', '浅黄色'],
  ['#d1f7d6', '浅绿色'],
  ['#ccebf7', '浅蓝色'],
  ['#d6cdf7', '浅紫色'],
  ['#fad2e7', '浅粉色'],
] as const

function ring(colors: readonly (readonly [string, string])[], radius: number) {
  return colors.map(([color, name], index) => {
    const angle = (index * Math.PI * 2) / colors.length - Math.PI / 2
    return { color, name, x: radius * Math.cos(angle), y: radius * Math.sin(angle) }
  })
}

export const colorWheelSwatches = [
  ...ring(outer, 23.944),
  ...ring(inner, 13.62),
  { color: '#ffffff', name: '白色', x: 0, y: 0 },
]
