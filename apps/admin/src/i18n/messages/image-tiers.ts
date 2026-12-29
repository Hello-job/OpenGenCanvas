export const imageTiers = {
  title: 'GPT Image 2.6 分档预估',
  base: '1K 低质量起价',
  dynamic: '填 0 时按渠道、画幅和输入自动估算。下表以 1K 方图起价 7 分为例。',
  fixed: '固定起价适用于所有画幅。表中为每张图片的预估积分。',
  resolutionStep: '分辨率每升一档加分',
  resolutionHint: '从 1K 到 2K、从 2K 到 4K 各加一次。',
  quality: '质量',
  step: '比上一档增加',
  qualityNames: ['低', '中', '高', '超高', '最高'],
  stepLabel: (quality: string) => `${quality}质量加分`,
  preview: '各档每张预估积分',
  note: '自动质量按最高档预估。超过预占上限时，画布显示按用量预估的积分。',
}
