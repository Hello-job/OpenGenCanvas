import { imageGeneratorMessages } from '@/i18n/messages/image-generator'
import { cn } from '@opengencanvas/ui/lib/utils'
import { imageGenerationExamples } from '@opengencanvas/client/lib/tool-media'
import { useToolMedia } from '@/lib/media/hooks/use-tool-media'

const examples = [
  {
    ...imageGenerationExamples[0],
    summary: '柔和的窗光、暖色肤调和细微表情，拍一张自然的人像。',
    band: 'bg-[#876959]',
    prompt: `拍摄一张横幅电影感人像。画面中的年轻女性靠近窗边，手指轻轻托住下巴，目光越过镜头，嘴角微微上扬，像正在听朋友说话。镜头取到肩膀，脸部略偏离画面中心，视线方向留出空间。

光线与色彩：午后的自然光从画面左上方落下，照亮眉骨、鼻尖和一侧脸颊。阴影里留一点冷青色环境反光，背景是一间安静的房间，只留下虚化的轮廓和深浅色块。

拍摄细节：用中长焦和浅景深，把焦点放在靠近镜头的一只眼睛上。保留皮肤纹理、细小发丝和针织衣料的质感。让额头到下颌的明暗变化柔和，整体色调接近温暖、细腻的胶片冲印照片。`,
  },
  {
    ...imageGenerationExamples[1],
    summary: '用留白、纸张肌理与侧光，为一盒茶设计产品海报。',
    band: 'bg-[#988458]',
    prompt: `为一款普洱茶设计横版产品海报。主体是一只哑光米白纸盒，占画面右侧约三分之一，略微转向镜头，侧面和正面都清晰可见。纸盒底端印浅灰山形线稿，正面只保留小幅黑色中文品名「普洱」，旁边点一枚暗红小印章。

左侧预留大面积暖白空间，放置醒目的两字品名和一行简短的小字。文字、纸盒顶部和底部细线对齐，版面有呼吸感。背景与台面连成一体，柔和的斜向日光从左上方照过来，盒身的投影朝右后方延伸。

近看能看到盒面的纤维与压纹，远看先读到清晰的轮廓和标题。配色以米白、墨灰和少量朱砂红为主，保留质朴的茶叶包装气质。`,
  },
  {
    ...imageGenerationExamples[2],
    summary: '将海岸、浪花与岩崖编排成一幅横向旅行杂志跨页。',
    band: 'bg-[#587c72]',
    prompt: `制作一张横向旅行杂志跨页，以海边峭壁为主题。顺着灰白色海浪看向远处的海岬，前景是被风压低的草叶和裸露的岩石，海岸线从画面左下延续到右上。一位穿暖橙色外套的徒步者站在左下方，保留足够距离表现人的尺度。

海面的蓝绿色层次从近处深青过渡到雾中的浅灰。浪花沿岩壁勾出细碎白线，云层透下一束柔光。大标题「向海而行」置于上方天空的留白处，字重偏细；底部一小行旅行日期和地点，与远处水平线平行。

呈现纸本杂志的细小颗粒和柔和墨色。保持宽阔、安静的构图，让读者的目光从人物沿着岩崖慢慢移向海平面。`,
  },
] as const

type ImageExampleGalleryProps = {
  modelName?: string
  disabled: boolean
  onApply: (prompt: string) => void
}

export function ImageExampleGallery({ modelName, disabled, onApply }: ImageExampleGalleryProps) {
  const source = useToolMedia()
  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <section
        aria-label={imageGeneratorMessages.exampleGallery}
        className="flex min-h-full flex-col items-center justify-center gap-5 py-4 md:gap-10"
      >
        <h1 className="text-sm font-semibold">{imageGeneratorMessages.exampleHeading}</h1>
        <div className="grid w-full snap-x auto-cols-[min(76vw,262px)] grid-flow-col gap-2 overflow-x-auto pb-1 sm:auto-cols-auto sm:grid-flow-row sm:grid-cols-3">
          {examples.map((example) => (
            <button
              key={example.name}
              type="button"
              disabled={disabled}
              aria-label={imageGeneratorMessages.tryExamplePrefix + example.name}
              onClick={() => onApply(example.prompt)}
              className="group flex min-w-0 snap-center flex-col overflow-hidden rounded-xl bg-card text-left focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-selection disabled:cursor-not-allowed"
            >
              <span
                className={cn(
                  'relative flex aspect-[1.38] w-full flex-col justify-end overflow-hidden',
                  example.band,
                )}
              >
                <img
                  src={source(`example.image-generator.${example.id}`, example.cover)}
                  alt=""
                  className="absolute inset-0 h-[83%] w-full object-cover transition-transform motion-safe:group-hover:scale-[1.03] motion-reduce:transition-none"
                />
                {modelName && (
                  <span className="relative mx-3 mb-1 max-w-[85%] self-start truncate rounded bg-black/45 px-1.5 py-0.5 text-sm text-white">
                    {modelName}
                  </span>
                )}
                <span className="relative flex min-h-10 items-center gap-1 px-3 pb-1 text-white">
                  <span className="min-w-0 flex-1 font-medium">{example.name}</span>
                  <span className="shrink-0 rounded-lg border border-white/30 bg-black/15 px-2 py-1 group-hover:bg-black/25">
                    {imageGeneratorMessages.tryExample}
                  </span>
                </span>
              </span>
              <span className="p-3 text-sm leading-5 text-muted-foreground">{example.summary}</span>
            </button>
          ))}
        </div>
      </section>
    </div>
  )
}
