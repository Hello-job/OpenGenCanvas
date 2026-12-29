import type { ProductTool } from '@opengencanvas/client/lib/product-set/tools'

export const shotExampleCovers = {
  white: '/ecommerce-examples/bottle-1.webp',
  poster: '/image-templates/product-set.png',
  photography: '/ecommerce-examples/bottle-1.webp',
  scene: '/skill-covers/mm-3d-product-commercial.webp',
  detail: '/ecommerce-examples/bottle-4.webp',
  ingredients: '/ecommerce-examples/bottle-3.webp',
  comparison: '/tool-covers/product-set.webp',
  size: '/skill-covers/mm-brand-ad.webp',
  specs: '/tool-covers/product-set.webp',
}

export type ProductExampleImage = { src: string; label: string; width: number; height: number }
export type ProductExample = {
  id: string
  name: string
  inputs: ProductExampleImage[]
  outputs: ProductExampleImage[]
}

// Illustrative examples. Administrators can replace each input and output independently.
export const productExamples: Record<ProductTool, ProductExample[]> = {
  'product-set': [
    {
      id: 'product-set-1',
      name: '风格参考 1',
      inputs: [
        {
          src: '/ecommerce-examples/bottle-1.webp',
          label: '商品原图',
          width: 764,
          height: 764,
        },
      ],
      outputs: [
        {
          src: '/ecommerce-examples/bottle-2.webp',
          label: '主图',
          width: 764,
          height: 764,
        },
        {
          src: '/ecommerce-examples/bottle-3.webp',
          label: '卖点解析',
          width: 764,
          height: 764,
        },
        {
          src: '/ecommerce-examples/bottle-4.webp',
          label: '细节特写',
          width: 764,
          height: 764,
        },
        {
          src: '/tool-covers/product-set.webp',
          label: '商品规格',
          width: 720,
          height: 405,
        },
      ],
    },
    {
      id: 'product-set-2',
      name: '风格参考 2',
      inputs: [
        {
          src: '/marketing/opengencanvas/product-v1.webp',
          label: '商品原图',
          width: 1122,
          height: 1402,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-3d-product-commercial.webp',
          label: '主图',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-product-dynamic-poster-video.webp',
          label: '卖点解析',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-lip-product-ad-generator.webp',
          label: '细节特写',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-minimalist-product-ad-generator.webp',
          label: '商品规格',
          width: 640,
          height: 360,
        },
      ],
    },
    {
      id: 'product-set-3',
      name: '风格参考 3',
      inputs: [
        {
          src: '/tool-covers/product-retouch.webp',
          label: '商品原图',
          width: 720,
          height: 405,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-digital-product-promo-generator.webp',
          label: '主图',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-ecommerce-visual-creator.webp',
          label: '卖点解析',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-typography-product-tvc.webp',
          label: '细节特写',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-brand-ad.webp',
          label: '商品规格',
          width: 640,
          height: 360,
        },
      ],
    },
  ],
  'detail-page': [
    {
      id: 'detail-page-1',
      name: '风格参考 1',
      inputs: [
        {
          src: '/ecommerce-examples/bottle-1.webp',
          label: '商品原图 1',
          width: 764,
          height: 764,
        },
        {
          src: '/ecommerce-examples/bottle-2.webp',
          label: '商品原图 2',
          width: 764,
          height: 764,
        },
        {
          src: '/ecommerce-examples/bottle-3.webp',
          label: '商品原图 3',
          width: 764,
          height: 764,
        },
      ],
      outputs: [
        {
          src: '/ecommerce-examples/bottle-4.webp',
          label: '详情长图',
          width: 764,
          height: 764,
        },
        {
          src: '/tool-covers/detail-page.webp',
          label: '详情模块 1',
          width: 720,
          height: 405,
        },
        {
          src: '/tool-covers/product-set.webp',
          label: '详情模块 2',
          width: 720,
          height: 405,
        },
        {
          src: '/skill-covers/mm-3d-product-commercial.webp',
          label: '详情模块 3',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-product-dynamic-poster-video.webp',
          label: '详情模块 4',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-ecommerce-visual-creator.webp',
          label: '详情模块 5',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-typography-product-tvc.webp',
          label: '详情模块 6',
          width: 640,
          height: 360,
        },
      ],
    },
    {
      id: 'detail-page-2',
      name: '风格参考 2',
      inputs: [
        {
          src: '/marketing/opengencanvas/product-v1.webp',
          label: '商品原图 1',
          width: 1122,
          height: 1402,
        },
        {
          src: '/skill-covers/mm-3d-product-commercial.webp',
          label: '商品原图 2',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-product-dynamic-poster-video.webp',
          label: '商品原图 3',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-lip-product-ad-generator.webp',
          label: '详情长图',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-minimalist-product-ad-generator.webp',
          label: '详情模块 1',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-handdrawn-product-poster-motion.webp',
          label: '详情模块 2',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-ecommerce-visual-creator.webp',
          label: '详情模块 3',
          width: 640,
          height: 360,
        },
        {
          src: '/tool-covers/product-retouch.webp',
          label: '详情模块 4',
          width: 720,
          height: 405,
        },
        {
          src: '/skill-covers/mm-brand-ad.webp',
          label: '详情模块 5',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-brand-promo-video-generator.webp',
          label: '详情模块 6',
          width: 640,
          height: 360,
        },
      ],
    },
    {
      id: 'detail-page-3',
      name: '风格参考 3',
      inputs: [
        {
          src: '/tool-covers/product-retouch.webp',
          label: '商品原图 1',
          width: 720,
          height: 405,
        },
        {
          src: '/skill-covers/mm-digital-product-promo-generator.webp',
          label: '商品原图 2',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-ecommerce-visual-creator.webp',
          label: '商品原图 3',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-typography-product-tvc.webp',
          label: '详情长图',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-brand-ad.webp',
          label: '详情模块 1',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/logo-lockup.webp',
          label: '详情模块 2',
          width: 640,
          height: 427,
        },
        {
          src: '/skill-covers/brand-guidelines.webp',
          label: '详情模块 3',
          width: 640,
          height: 427,
        },
        {
          src: '/skill-covers/mm-brand-visual-system-designer.webp',
          label: '详情模块 4',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/packaging-design.webp',
          label: '详情模块 5',
          width: 640,
          height: 427,
        },
        {
          src: '/skill-covers/brand-system-builder.webp',
          label: '详情模块 6',
          width: 640,
          height: 360,
        },
      ],
    },
  ],
  'hot-seller-replicate': [
    {
      id: 'hot-seller-replicate-1',
      name: '风格参考 1',
      inputs: [
        {
          src: '/marketing/opengencanvas/product-v1.webp',
          label: '参考构图',
          width: 1122,
          height: 1402,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-minimalist-product-ad-generator.webp',
          label: '构图示例',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-3d-product-commercial.webp',
          label: '风格示例',
          width: 640,
          height: 360,
        },
      ],
    },
    {
      id: 'hot-seller-replicate-2',
      name: '风格参考 2',
      inputs: [
        {
          src: '/skill-covers/mm-ecommerce-visual-creator.webp',
          label: '参考构图',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/skill-covers/mm-handdrawn-product-poster-motion.webp',
          label: '构图示例',
          width: 640,
          height: 360,
        },
        {
          src: '/skill-covers/mm-brand-ad.webp',
          label: '风格示例',
          width: 640,
          height: 360,
        },
      ],
    },
    {
      id: 'hot-seller-replicate-3',
      name: '风格参考 3',
      inputs: [
        {
          src: '/ecommerce-examples/bottle-2.webp',
          label: '参考构图',
          width: 764,
          height: 764,
        },
      ],
      outputs: [
        {
          src: '/ecommerce-examples/bottle-1.webp',
          label: '构图示例',
          width: 764,
          height: 764,
        },
        {
          src: '/ecommerce-examples/bottle-4.webp',
          label: '风格示例',
          width: 764,
          height: 764,
        },
      ],
    },
  ],
  'product-retouch': [
    {
      id: 'product-retouch-1',
      name: '风格参考 1',
      inputs: [
        {
          src: '/ecommerce-examples/bottle-2.webp',
          label: '参考构图',
          width: 764,
          height: 764,
        },
      ],
      outputs: [
        {
          src: '/ecommerce-examples/bottle-1.webp',
          label: '质感示例',
          width: 764,
          height: 764,
        },
      ],
    },
    {
      id: 'product-retouch-2',
      name: '风格参考 2',
      inputs: [
        {
          src: '/skill-covers/mm-minimalist-product-ad-generator.webp',
          label: '参考构图',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/marketing/opengencanvas/product-v1.webp',
          label: '质感示例',
          width: 1122,
          height: 1402,
        },
      ],
    },
    {
      id: 'product-retouch-3',
      name: '风格参考 3',
      inputs: [
        {
          src: '/skill-covers/mm-3d-product-commercial.webp',
          label: '参考构图',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/tool-covers/product-retouch.webp',
          label: '质感示例',
          width: 720,
          height: 405,
        },
      ],
    },
  ],
  'product-recolor': [
    {
      id: 'product-recolor-1',
      name: '风格参考 1',
      inputs: [
        {
          src: '/skill-covers/mm-brand-ad.webp',
          label: '质感示例',
          width: 640,
          height: 360,
        },
      ],
      outputs: [
        {
          src: '/tool-covers/product-recolor.webp',
          label: '配色示例',
          width: 720,
          height: 405,
        },
      ],
    },
  ],
}
