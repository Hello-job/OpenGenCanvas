import type { CinemaPalette } from '@/pages/canvas/editor/cinema-look'
import cinemaStylePresets from '../../../server/internal/canvas/cinema_styles.json'
export { default as videoDirections } from '../../../server/internal/canvas/cinema_video.json'

export { cinemaStylePresets }

const paletteRows = [
  ['单色蓝色调', '56718a d5e0e2 a9c2cf 899aa5 789aa5 3f4d5b 243b5a 0d1724'],
  ['日系清新色调', 'f1eee7 d8e6e9 f0dccf c7d5df ddbaa9 b8b7cb 8e98b2 555f75'],
  ['雾蓝米白色调', 'a8bac4 e3ded0 b7aa8e c7a08d 8f9a82 7f98a8 9b8975 414a50'],
  ['复古糖果色调', 'f4a8b9 ffe9ec f5cba7 e8a798 d4a8c7 8fa0b3 7e7089 5b4a63'],
  ['暖黄灰褐色调', 'c69a48 d2bb86 b98262 a84335 66634a 4f615b 59402d 1d1a15'],
  ['冷青琥珀色调', '123c40 cac8a6 9b9948 a8795c b66f25 315c66 70272a 061719'],
  ['南法假日色调', '8e9a5e f3ead7 d9d2a0 a9c6d5 5fb0a4 c88a66 9c8fb8 3a3f24'],
  ['沙漠史诗色调', 'c99a5b ede0c6 e4c48c c0885e 8c8578 b9743e 6e4a2e 3a342c'],
  ['复古好莱坞色调', 'd8a840 f4eddf f6e6b8 d8a898 2a8a3a 3a7aba a83b44 3a2e22'],
  ['幻彩史诗色调', '8f0b18 9b7a3b 607fa3 a66f54 a76522 777033 315d5a 101516'],
  ['过期暖黄色调', 'b88932 e2d09a d2a84b b27a55 747632 514b32 673b32 1f2417'],
  ['琥珀棕褐色调', '9a6434 d5be91 b8874e a87557 6b4228 494534 5b302b 241a15'],
  ['法式红绿色调', '315e28 d4c68e b89a2e b77c56 477b78 a63828 6f2725 182719'],
  ['墨绿暖黄色调', '33483a c8b276 b28a2e a8755c b3543e 4f7770 76523a 121a16'],
  ['灰绿砖红色调', '87a99a b8c8b4 a9785a b65c49 6a442d 24543c 182b43 101614'],
  ['韩系冷青色调', '647776 c5cbc6 a28c79 7d877a 77705e 674e49 293738 111817'],
  ['赛博冷绿色调', '607b68 dce2cd b4c1ac a79e79 7c7150 4b7469 243b2d 0b1510'],
  ['灰蓝海岸色调', '146f75 e5dfc0 b3a075 ac927b 78918b 414235 123f43 081918'],
  ['米黄天蓝色调', '2fa5a5 e7d6a2 91c4bd d6aa63 83a98d c98b6f b96543 284a4a'],
  ['青橙色调', 'c87a2a ede3ce e8b85e c9976b 6e7a80 1f5d78 6e3d1e 241611'],
  ['港片霓虹色调', '1c3b54 c9926b d9803a 2fa37e 5e7a3e a62a4e 24413a 0c0e10'],
  ['孔雀蓝色调', '0d4059 d8d6ce b49362 b77c78 6f8791 a91424 071c2b 05090d'],
  ['暗黑冷色调', '35424e c4c8c8 77818a 927b6c 4a4b3e 5a3734 202b35 090c10'],
  ['单色红色调', 'a3131a e7aaa0 b77a78 e05b50 c92a28 681017 4b2020 230609'],
  ['绛红紫灰色调', 'b00018 c28b91 b77c78 686777 754849 721f25 292632 2a0c0b'],
  ['都市暮色蓝调', '5a5566 f0e4c8 e0b79a cab9b2 c8a6ae 6e5a4a 2a2838 0d0b0e'],
  ['黑白纪实色调', '808080 e4e0d6 d6d0c4 c9c9c9 a6a6a6 5a5a5a 363636 0e0e0e'],
]
export const cinemaPalettes: CinemaPalette[] = paletteRows.map(([name, hex]) => ({
  name,
  colors: hex.split(' ').map((color) => '#' + color),
}))

export const cinemaStyles = cinemaStylePresets.map(({ name, cover }) => [name, cover] as const)

export const cinemaMotions = [
  '迎面跟拍',
  '侧面跟拍',
  '镜头左移',
  '镜头右移',
  '镜头上移',
  '镜头下移',
  '急速推进',
  '急速后移',
  'FPV穿越机',
  '一镜到底',
  '盘旋抬升',
  '手持拍摄',
  '低角度环绕',
  '第一视角',
  '希区柯克',
  '子弹时间',
  '快速摇摄',
  '定格抽帧',
  '焦点转移',
  '机械臂',
] as const

export const cinemaMotionDirections: Record<(typeof cinemaMotions)[number], string> = {
  迎面跟拍: '镜头在主体前方平稳后退，保持正面构图和相对距离。',
  侧面跟拍: '镜头从侧面与主体平行移动，保持主体在画面内的位置。',
  镜头左移: '镜头向左平移，保留近景与远景的视差。',
  镜头右移: '镜头向右平移，保留近景与远景的视差。',
  镜头上移: '机位垂直上升，逐步揭示高处和更远的背景。',
  镜头下移: '机位垂直下降，逐步揭示画面下方的空间。',
  急速推进: '镜头朝主体快速前移，由远景迅速收至近景。',
  急速后移: '镜头从主体近处快速后撤，迅速揭示周围空间。',
  FPV穿越机: '以第一视角加速穿过场景，过弯时带有连续倾斜与视差。',
  一镜到底: '保持连续运镜和动作衔接，全程无剪切。',
  盘旋抬升: '镜头围绕主体移动并持续抬高机位，逐步转为俯视。',
  手持拍摄: '保持自然的轻微机位起伏和惯性，主体清楚可辨。',
  低角度环绕: '以贴近地面的低机位围绕主体移动，保持仰拍视角。',
  第一视角: '以主体视线高度移动，让画面随其视线和步伐变化。',
  希区柯克: '机位移动与镜头变焦方向相反，主体大小基本稳定，背景透视明显改变。',
  子弹时间: '主体动作近乎停滞时，机位绕主体移动，显露不同角度。',
  快速摇摄: '机位快速转向，利用短暂的运动模糊连接两个构图。',
  定格抽帧: '有节奏地保留离散动作帧，形成短暂停留与跳跃变化。',
  焦点转移: '镜头构图保持稳定，焦点从前景平滑转向后景。',
  机械臂: '沿精确、连贯的弧线改变机位和角度，稳定地跟随主体。',
}
