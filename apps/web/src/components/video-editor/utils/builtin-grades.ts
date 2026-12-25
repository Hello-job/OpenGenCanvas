import { NEUTRAL_CLIP_COLOR } from './clip-appearance'

// 从参考图按亮度采样，再手调分色和保留的原片色度。工程保存参数，离线渲染不读取封面。
function look(id: string, name: string, chroma: number, stops: string) {
  const palette = stops.split(' ').map((hex) => parseInt(hex, 16))
  return {
    id,
    name,
    color: {
      ...NEUTRAL_CLIP_COLOR,
      formulaVersion: 1 as const,
      lut: { name, palette, chroma, intensity: 50 },
    },
  }
}

export const builtinGrades = [
  look('styling-01', '古希腊罗马', 0.72, '221301 44311c 64523b 817f71 a8a99b e0c8a5 ffe7c3'),
  look('styling-02', '韩式宫廷', 0.84, '000803 131d17 2d3229 514a3d 8d6f5b cf9c75 f4d0a4'),
  look('styling-03', '30年代好莱坞', 0.4, '040502 161b18 352f2b 614142 945b5b cb9480 f4cbb5'),
  look('styling-04', '赫本风', 0.33, '000500 101f14 233a2a 50604a 9a8c71 c9c1a7 eeeedf'),
  look('styling-05', '复古街头', 0.86, '050803 1f231a 43463d 737066 c1bab3 e2dcd7 faf5f0'),
  look('styling-06', '怀旧摩登', 0.66, '10100a 23241e 3d3831 675341 b08a69 d7b492 f3e4c7'),
  look('styling-07', 'Y2K千禧风', 1.15, '0c0f06 2c2d25 51524d 908280 ccaaa0 d3d7d3 f8f6ef'),
  look('styling-08', '现代极简', 0.56, '000806 1d201c 696154 b6b9ba ced4d7 e4e8ec f8fdff'),
  look('styling-09', '近未来', 0.8, '010c18 172435 2f425d 4d6a8b 7d94ba c4cae7 eaf7ff'),
  look('styling-10', '欧洲宫廷', 0.78, '000803 152119 2e3a2c 53583c 847755 caa67b e6d1b2'),
  look('color_palette-01', '墨绿暗调', 0.65, '030a00 172010 2a3823 405334 527a48 63b667 89f39e'),
  look('color_palette-02', '深夜冷蓝', 0.65, '010510 071527 102c44 21465e 356981 61a1b9 bce6ee'),
  look('color_palette-03', '月光蓝', 0.55, '0a0a03 192120 1f3a54 2757a0 337dd5 4ba5fa a5d3ff'),
  look('color_palette-04', '麦田金', 0.87, '0d1909 19392d 585633 aa7335 d28d44 eca75a ffc073'),
  look('color_palette-05', '沙丘橙', 0.7, '0d0400 461809 952f13 c94921 fe702d ff9340 ffaf58'),
  look('color_palette-06', '暗夜红', 0.6, '070100 1b1512 392824 5d3b35 7e4e49 b36361 e48381'),
  look('color_palette-07', '粉紫黄昏', 0.83, '0d0913 252332 3e3c51 5d566e ad7e9e c599b4 dfb1c7'),
  look('color_palette-08', '复古暖棕', 0.61, '110601 32221a 73513b ab8e77 d1b195 f3d0aa ffe9bf'),
  look('color_palette-09', '经典黑白', 0, '000000 1d1d1d 484848 808080 b4b4b4 e3e3e3 ffffff'),
  look('color_palette-10', '复古港风', 1.04, '050600 201a10 532b23 9b3e38 e0594d ff8b5b ffd384'),
  look('color_palette-11', '法式红绿', 1.08, '10251f 245136 53794c 998556 c68062 f4aa88 fff1cb'),
  look('color_palette-12', '王家卫色调', 1.1, '030f0d 0a4936 217249 9a8434 df9b3d feb878 fff5ac'),
  look('color_palette-13', '韦斯安德森', 0.78, '290d00 672304 78441c 726a58 d68362 e19d77 eabd8b'),
  look('color_palette-14', '红蓝撞色', 1.03, '050922 091c75 103fa8 775381 dd4838 ff9272 fff1db'),
  look('color_palette-15', '爱乐之城', 1.05, '0b0c35 242374 604293 aa628d ed9273 ffc988 fff8df'),
  look('color_palette-16', '芭比粉', 0.96, '290b28 7e2055 cb4387 eb80b9 fcaad4 ffd5e9 fff7fc'),
  look('color_palette-17', '红绿撞色', 1.09, '061912 084a33 108358 98603a e64c42 ff9c70 fff2d9'),
  look('color_palette-18', '青灰冷调', 0.61, '000811 131e28 253846 3a5b6b 568395 88b2c1 cbe8f0'),
  look('lighting-01', '伦勃朗光', 0.83, '000407 15181a 322f2b 4f453d 6d5e53 958173 e3b188'),
  look('lighting-02', '火光', 0.75, '001211 1e2522 4c392b b5522d fb8b4c f3e3ba fffce9'),
  look('lighting-03', '剪影', 0.43, '000201 131615 193e2f 196e5a 1c9f8d 1ad8c4 7dfff1'),
  look('lighting-04', '逆光', 0.78, '100f02 372513 643d20 8a5c33 ba8148 e8bd7a fffbea'),
  look('lighting-05', '蝴蝶光', 0.85, '000307 13181b 272d30 3b4646 69695f daa97f f2d4bd'),
  look('lighting-06', '交叉柔光', 0.84, '040c0f 1e272a 44423d 6b6158 8c817a ead4b4 fdf8eb'),
  look('lighting-07', '正午硬光', 0.97, '190f01 442e1d 3a5b6e 547d95 999d9b dcbca5 f5e0cf'),
  look('lighting-08', '窗光', 0.76, '030f05 172319 2b372e 455347 697769 8b988b b1bbac'),
  look('lighting-09', '烛光', 0.63, '040a05 1b1f17 3a3528 634d38 9a6c44 ee944e ffd08b'),
  look('lighting-10', '阴阳光', 0.75, '050802 1a1e16 2f332b 555240 8e7345 e1b972 ffdd91'),
  look('lighting-11', '顶光', 0.8, '000000 141414 282826 403c3a 5b534d 877365 be9f87'),
  look('lighting-12', '底光', 0.8, '000406 12171c 272b2f 3a424a 5e697d 8a9dc3 acc0e9'),
  look('lighting-13', '轮廓光', 0.82, '000707 0e1d1d 203435 445d58 60928e 99d9da ddffff'),
  look('lighting-14', '美人柔光', 0.72, '000a0f 112029 22384f 57525a 9e7a7b e9b6a8 f7f4f3'),
]
