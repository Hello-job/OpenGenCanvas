export type StudioMode = 'idea' | 'script' | 'redraw' | 'commerce-drama' | 'marketing'
export type StudioPreset = {
  title: string
  category: string
  cover: string
  prompt: string
  style?: string
}
export const studioCover = (name: string) => '/skill-covers/' + name + '.webp'
export const dramaPresets: StudioPreset[] = [
  {
    title: '旧书店的来客',
    category: '仿真人剧',
    cover: 'drama-bookshop',
    style: '都市写实',
    prompt: '旧书店关门前，一位访客拿来一本还没有出版的书。用三个镜头揭开书与店主的关系。',
  },
  {
    title: '云端列车',
    category: '漫剧',
    cover: 'drama-night-train',
    style: '国漫',
    prompt: '一辆只在雨夜停靠的列车上，年轻画师把乘客即将遗忘的记忆画进速写本。',
  },
  {
    title: '最后一单',
    category: '电商短剧',
    cover: 'drama-delivery',
    prompt: '两位同名快递员拿错了最后一单，因一件商品的特别用途，在同一栋楼里找到对方。',
  },
  {
    title: '灯塔来信',
    category: '出海短剧',
    cover: 'drama-lighthouse',
    style: '电影写实',
    prompt: '海边灯塔收到一封寄给二十年前守塔人的信。用一个反转串起两代人的选择。',
  },
  {
    title: '檐下旧梦',
    category: '仿真人剧',
    cover: 'drama-eaves',
    style: '古装',
    prompt: '回乡修祖宅的木匠发现屋檐下的旧记号，沿着它找回一段被改写的家史。',
  },
  {
    title: '街角小宇宙',
    category: '漫剧',
    cover: 'drama-astronaut',
    style: '3D 动画',
    prompt: '住在玩具店的微型宇航员每天执行一次街区探索，今天的任务是修好一盏星星灯。',
  },
]
export const marketingPresets: StudioPreset[] = [
  {
    title: '香氛光影',
    category: '商品展示',
    cover: 'mm-minimalist-product-ad-generator',
    prompt: '用柔和侧光勾勒瓶身，微距展示材质和反光，以完整商品定格收尾。',
  },
  {
    title: '清晨果汁',
    category: '社媒营销',
    cover: 'mm-3d-product-commercial',
    prompt: '以清晨厨房为场景，用水果切开、果汁倒入玻璃杯、商品出现三个动作串起短片。',
  },
  {
    title: '都市穿搭',
    category: '社媒营销',
    cover: 'mm-fashion-scene-video-planner',
    prompt: '角色从通勤街景走入咖啡店，以自然转身展示穿搭，从全身切到商品细节。',
  },
  {
    title: '零件组装',
    category: '创意广告',
    cover: 'mm-digital-product-promo-generator',
    prompt: '以悬浮分解的方式展示商品部件，让部件依次归位，最后缓慢环绕成品。',
  },
  {
    title: '色彩工厂',
    category: '营销海报',
    cover: 'mm-handdrawn-product-poster-motion',
    prompt: '让商品居中，使用高饱和色块和有节奏的阴影，生成以平面海报为构图的广告。',
  },
  {
    title: '手持新品',
    category: '商品展示',
    cover: 'mm-lip-product-ad-generator',
    prompt: '拍摄一只手打开新品包装，切到产品质地特写，再回到实际使用场景。',
  },
  {
    title: '剪影转场',
    category: '创意广告',
    cover: 'mm-match-cut-product-ads',
    prompt: '使用商品轮廓匹配转场，把产品自然连接到三个生活场景。',
  },
  {
    title: '纸上品牌',
    category: '营销海报',
    cover: 'mm-brand-ad',
    prompt: '以纸张肌理和剪纸元素建立背景，围绕商品排出留白明确的海报构图。',
  },
]
