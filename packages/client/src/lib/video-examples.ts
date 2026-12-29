export const videoExamples = [
  { id: 'product', name: '商品推镜', cover: '/marketing/opengencanvas/product-v1.webp' },
  { id: 'fashion', name: '人物近景', cover: '/skill-covers/mm-fashion-scene-video-planner.webp' },
  { id: 'scene', name: '环境运镜', cover: '/skill-covers/mm-cinematic-environment-design.webp' },
  { id: 'collage', name: '复古拼贴', cover: '/skill-covers/mm-retro-collage-motion-film.webp' },
  { id: 'beauty', name: '美妆特写', cover: '/skill-covers/mm-lip-product-ad-generator.webp' },
  { id: 'architecture', name: '建筑拉镜', cover: '/skill-covers/mm-architecture-flythrough.webp' },
] as const

export type VideoExample = (typeof videoExamples)[number]
export const videoExampleFile = (example: VideoExample) => `/tool-examples/video/${example.id}.mp4`
