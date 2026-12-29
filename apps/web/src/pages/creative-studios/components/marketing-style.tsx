import { useState } from 'react'
import { cn } from '@opengencanvas/ui/lib/utils'
import { CreationDialog } from '@/components/platform/creation-dialog'
import { studioCover } from '../studio-presets'

const videoStyles = [
  ['通用', 'mm-fashion-scene-video-planner'],
  ['带货短剧', 'mm-costume-comedy-ad-generator'],
  ['图片一键转动态', 'mm-product-dynamic-poster-video'],
  ['口播推荐种草视频', 'mm-half-narrated-live-action-short-drama'],
  ['达人带货', 'mm-lip-product-ad-generator'],
  ['品牌大片', 'mm-brand-ad'],
  ['产品TVC', 'mm-typography-product-tvc'],
  ['商品脆皮解压捏捏', 'mm-handdrawn-product-poster-motion'],
  ['产品360度展示视频', 'mm-blender-product-film'],
  ['产品细节展示视频', 'mm-digital-product-promo-generator'],
  ['制作过程广告', 'mm-editable-product-motion-films'],
  ['原料环绕产品', 'mm-3d-product-commercial'],
  ['商品拆盒展示', 'packaging-product-visuals'],
] as const

const imageStyles = [
  videoStyles[0],
  ['产品使用场景图', 'mm-minimalist-product-ad-generator'],
  ['产品白底图', 'mm-ecommerce-visual-creator'],
  ['亚马逊英雄图', 'mm-3d-product-commercial'],
  ['超写实高级质感模特商拍', 'mm-fashion-scene-video-planner'],
  ['商品摄影图', 'mm-brand-ad'],
  ['商品成分图', 'packaging-product-visuals'],
  ['产品效果对比图', 'mm-product-dynamic-poster-video'],
  ['尺寸/容量/尺码图', 'mm-digital-product-promo-generator'],
  ['商品参数图', 'mm-typography-product-tvc'],
  ['产品细节展示图', 'mm-lip-product-ad-generator'],
  ['通用电商主图设计', 'mm-handdrawn-product-poster-motion'],
  ['亚马逊产品场景图', 'mm-editable-product-motion-films'],
  ['亚马逊电商主图设计', 'mm-blender-product-film'],
] as const
export function MarketingStyle({
  image,
  value,
  disabled,
  onChange,
}: {
  image: boolean
  value?: string
  disabled: boolean
  onChange: (v: string) => void
}) {
  const [open, setOpen] = useState(false)
  const styles = image ? imageStyles : videoStyles
  const [name, cover] = styles.find(([label]) => label === value) ?? styles[0]
  return (
    <>
      <button
        type="button"
        disabled={disabled}
        onClick={() => setOpen(true)}
        aria-label={`选择营销风格：${name}`}
        className="relative size-16 shrink-0 overflow-hidden rounded-xl sm:size-24"
      >
        <img alt="" src={studioCover(cover)} className="size-full object-cover" />
        <span className="absolute inset-x-0 bottom-0 bg-linear-to-t from-black/80 to-transparent p-1 pt-3 text-white">
          {name}
        </span>
      </button>
      <CreationDialog title="选择风格" open={open} onOpenChange={setOpen} wide>
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-5">
          {styles.map(([label, img]) => (
            <button
              type="button"
              key={label}
              aria-pressed={label === name}
              onClick={() => {
                onChange(label)
                setOpen(false)
              }}
              className="grid content-start gap-2 text-left"
            >
              <img
                alt=""
                src={studioCover(img)}
                className={cn(
                  'aspect-[3/4] w-full rounded-xl object-cover',
                  label === name && 'ring-2 ring-foreground',
                )}
              />
              {label}
            </button>
          ))}
        </div>
      </CreationDialog>
    </>
  )
}
