// Only Go determines charge amounts. These helpers convert display values to
// integer minor-unit strings without Number or floating point rounding.
export function parseCredits(value: string): string {
  if (!/^(0|[1-9]\d{0,12})(\.\d{1,6})?$/.test(value)) throw new Error('积分最多保留六位小数')
  const [whole, fraction = ''] = value.split('.')
  const minor = BigInt(whole) * 1000000n + BigInt(fraction.padEnd(6, '0'))
  if (minor > 9000000000000000n) throw new Error('积分超出范围')
  return String(minor)
}
export function formatCredits(value: string): string {
  const n = BigInt(value)
  const sign = n < 0n ? '-' : ''
  const absolute = n < 0n ? -n : n
  const decimal = String(absolute % 1000000n)
    .padStart(6, '0')
    .replace(/0+$/, '')
  return `${sign}${absolute / 1000000n}${decimal ? `.${decimal}` : ''}`
}
export const creditKinds: Record<string, string> = {
  test_recharge: '测试充值',
  recharge: '充值',
  recharge_hold: '退款冻结',
  recharge_refund: '充值退款',
  recharge_release: '退款解冻',
  redeem: '兑换码',
  signup: '注册赠送',
  checkin: '每日签到',
  adjust: '调整',
  allocate: '分配',
  reclaim: '收回',
  reserve: '预留',
  settle: '扣除',
  release: '释放',
  uncertain: '待核对',
  refund: '补偿',
  member_removed: '成员额度收回',
}
