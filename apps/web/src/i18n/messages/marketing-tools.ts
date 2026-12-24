export const marketingToolMessages = {
  category: '营销与商品',
  studio: '营销工作室',
  product: '商品图',
  scene: '场景图',
  style: '营销风格：',
  reserve: (amount: string) => '预占 ' + amount + ' 积分',
  estimate: (amount: string) => '预估 ' + amount + ' 积分',
  productRole: '图1为商品',
  sceneRole: '图2为参考',
  guide: '请选择商品图',
  presets: {
    'product-photography': {
      title: '商品摄影',
      style: '商品摄影图',
      label: '布光',
      choices: ['窗边自然光', '影棚柔光', '侧逆光', '硬光投影'],
      field: '拍摄场景',
      placeholder: '例如，磨砂玻璃瓶放在浅色石台上，背景是失焦的绿叶。',
      direction:
        '为图1商品拍摄一张商业静物照片。按照场景布置机位和道具，统一透视、接触阴影和表面反光，保留真实材质与包装细节。',
    },
  },
  replicas: {
    'poster-remake': {
      title: '广告海报复刻',
      reference: '参考海报',
      field: '海报文案与排版要求',
      placeholder: '例如，标题为「山间清晨」，保留右上方留白，商品放在画面左侧。',
      direction:
        '根据最后一张参考海报的版式、留白、字级关系和光影重新设计广告海报，以前面的商品图替换主体。仅采用用户给出的海报文案，未提供文案时保留相应留白。',
      generate: '生成广告海报',
      missing: '请添加参考海报',
      duplicate: '商品图与参考海报不能相同',
    },
    'product-swap': {
      title: '商品替换',
      reference: '原始场景图',
      field: '替换位置与融合要求',
      placeholder: '例如，替换桌面左侧的杯子，保留手指遮挡和窗边投影。',
      direction:
        '将前面商品图中的同一商品放入最后一张场景图，替换其中指定的商品。保持场景机位、背景和其他物体不变，匹配商品的透视、尺度、遮挡、接触阴影与反射，不添加文字。',
      generate: '替换商品',
      missing: '请添加原始场景图',
      duplicate: '商品图与原始场景图不能相同',
    },
  },
  result: '查看本次作品',
  images: '图片作品',
} as const
