import { describe, expect, it } from 'vitest'
import {
  sharedChatRate,
  canConvert,
  listingChange,
  listingGroup,
  listingStatus,
  preferredStrategy,
} from '../utils/listing'
import { newOffer } from '../utils/listing-rules'
import type { CreditPriceModel } from '@opengencanvas/client/types/credits'
const item = {
  model: { id: 'binding', revision: 'v1', kind: 'image', fields: [] },
  actions: ['generation'],
  channelVersion: 4,
  connectionVersion: 5,
  listingVersion: 0,
  listed: false,
  enabled: true,
  version: 0,
  price: null,
  procurement: {
    version: 2,
    templateRevision: 'v1',
    tiers: [{ unit: 'request', cost: { currency: 'USD', rate: '2' } }],
  },
} as unknown as CreditPriceModel
describe('业务上架', () => {
  it('只提交网关版本引用和定价方式', () => {
    expect(preferredStrategy([item])).toBe('global')
    expect(listingChange(item, 'markup', 6, '12.5', newOffer())).toEqual({
      modelId: 'binding',
      templateRevision: 'v1',
      channelVersion: 4,
      connectionVersion: 5,
      priceVersion: 0,
      costVersion: 2,
      policyVersion: 6,
      listingVersion: 0,
      strategy: 'markup',
      markup: '12.5',
    })
  })
  it('筛选卡将每条记录归入一个分组，停用优先于上架标记', () => {
    expect(listingGroup(item)).toBe('pending')
    expect(listingGroup({ ...item, listed: true })).toBe('live')
    expect(listingGroup({ ...item, enabled: false })).toBe('blocked')
    expect(listingGroup({ ...item, enabled: false, listed: true })).toBe('blocked')
    expect(listingGroup({ ...item, provider: 'logical', enabled: false })).toBe('live')
  })
  it('停用、未上架、价格过期与生效独立判断', () => {
    const live = {
      ...item,
      listed: true,
      price: { templateRevision: 'v1' } as NonNullable<CreditPriceModel['price']>,
    }
    expect(listingStatus(item)).toBe('待上架')
    expect(listingStatus(live)).toBe('已上架')
    expect(preferredStrategy([live])).toBe('global')
    expect(preferredStrategy([{ ...live, listed: false }])).toBe('existing')
    expect(listingStatus({ ...live, enabled: false })).toBe('网关停用')
    const stale = { ...live, model: { ...item.model, revision: 'v2' } }
    expect(listingStatus(stale)).toBe('待核价')
    expect(canConvert(stale)).toBe(false)
    expect(canConvert({ ...item, procurement: undefined })).toBe(false)
    expect(preferredStrategy([stale])).toBe('manual')
  })
})

it('仅在三种动作完全同价时合并展示', () => {
  const rows = ['inference', 'compaction', 'memory_extraction'].map((action) => ({
    action,
    rate: '1',
  }))
  expect(sharedChatRate('chat', rows)).toBe(true)
  rows[1].rate = '2'
  expect(sharedChatRate('chat', rows)).toBe(false)
})
