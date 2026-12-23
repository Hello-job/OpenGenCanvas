export const walletCopy = {
  none: '暂无生成账单。首次生成后可在这里查看预占和结算。',
  empty: '暂无资金变动。充值、赠送和生成结算后会在这里显示。',
  limited: '组倍率为基础倍率，实际价格还取决于模型与规格。',
  session: '返回原会话',
  missingTokens: '未返回分项 Token 用量',
  units: {
    request: '按次',
    token: '按 Token',
    image: '按张',
    second: '按秒',
    character: '按字符',
    new_api_quota: '按网关回执',
  } as Record<string, string>,
  budgetLink: '查看本轮预算',
  missingOrder: '未找到当前支付订单，请刷新核实。',
  reasons: {
    disabled: '暂未开放充值，仍可使用兑换码。',
    no_channels: '暂无可用支付渠道。',
    no_products: '暂无上架的充值商品。',
    restricted: '商品暂不可购，请检查销售时间、库存或限购条件。',
  },
}
