import { videoExamples, videoExampleFile } from '@opengencanvas/client/lib/video-examples'
import { marketingImage } from '@/lib/marketing/seo'

export const media = (path: string) => `/marketing/opengencanvas/${path}`
export const demo = { src: media('showreel.mp4'), poster: marketingImage, title: 'OpenGenCanvas' }
export function exampleMedia(id: string) {
  const clip = videoExamples.find((example) => example.id === id)
  if (!clip) throw new Error(`Unknown video example: ${id}`)
  return { src: videoExampleFile(clip), poster: clip.cover }
}
export const headingClass =
  '[font-family:system-ui,sans-serif] text-[30px] font-bold leading-[1.2] tracking-[-0.01em] text-[#171717] lg:text-[36px]'
export const displayClass = '[font-family:system-ui,sans-serif] font-bold tracking-[-0.01em]'
export const containerClass = 'mx-auto w-full max-w-[1280px] px-8'
export const models = [
  {
    name: 'GPT Image 2',
    preview: { poster: '/tool-covers/image-generate.webp' },
    href: '/tools/image-generator',
  },
  {
    name: 'Nano Banana 2',
    preview: { poster: '/tool-covers/product-set.webp' },
    href: '/tools/image-generator',
  },
  { name: 'Grok Imagine', preview: exampleMedia('fashion'), href: '/tools/video-generator' },
  { name: 'HappyHorse', preview: exampleMedia('architecture'), href: '/tools/video-generator' },
  {
    name: 'Krea 2',
    preview: { poster: '/tool-covers/portrait.webp' },
    href: '/tools/image-generator',
  },
  { name: 'Veo 3', preview: exampleMedia('scene'), href: '/tools/video-generator' },
  {
    name: 'Seedream 5',
    preview: { poster: '/tool-covers/lighting.webp' },
    href: '/tools/image-generator',
  },
  { name: 'Seedance 2', preview: exampleMedia('product'), href: '/tools/video-generator' },
  { name: 'Kling 3', preview: exampleMedia('collage'), href: '/tools/video-generator' },
  {
    name: 'Flux 2',
    preview: { poster: '/tool-covers/multi-angle.webp' },
    href: '/tools/image-generator',
  },
  { name: 'ElevenLabs', preview: { poster: '/tool-covers/digital-human.webp' }, href: '/canvas' },
  { name: 'Runway Gen 4.5', preview: exampleMedia('beauty'), href: '/tools/video-generator' },
  {
    name: 'Wan',
    preview: { poster: '/tool-covers/video-frame.webp' },
    href: '/tools/video-generator',
  },
  {
    name: 'MiniMax',
    preview: { poster: '/tool-covers/video-extend.webp' },
    href: '/tools/video-generator',
  },
]
