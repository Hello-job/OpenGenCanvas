import { existsSync } from 'node:fs'
import { expect, it } from 'vitest'
import { catalogGroups } from '@opengencanvas/client/lib/tool-catalog'
import { catalogDescriptions } from '@/i18n/messages/tool-catalog'
import { catalogEntries, findUtility } from '../catalog-entries'

const all = catalogGroups.flatMap((group) =>
  group === '全部' ? [] : catalogEntries(group, false, true),
)
it('displays the 34 active primary tools once in order and keeps original tools available', () => {
  expect(catalogEntries('精选').map((t) => t.name)).toEqual([
    '视频复刻',
    '智能编辑',
    '智能超清',
    '视频局部重拍',
    '提示词反推',
    '插件与 CLI',
  ])
  expect(
    catalogEntries('视频')
      .slice(0, 6)
      .map((t) => t.name),
  ).toEqual(['视频生成', '视频编辑', '数字人', '视频延长', '视频改画幅', '视频翻译'])
  expect(
    catalogEntries('图片')
      .slice(0, 11)
      .map((t) => t.name),
  ).toEqual([
    '图片生成',
    '图片编辑',
    '图片复刻',
    '局部重绘',
    '图片去背景',
    '消除笔',
    '扩图',
    '妆造焕新',
    '图层分离',
    '图片多尺寸',
    '图片翻译',
  ])
  expect(
    catalogEntries('营销与商品')
      .slice(0, 6)
      .map((t) => t.name),
  ).toEqual(['带货短剧', '商品套图', '商品摄影', '商品广告', '广告海报复刻', '商品替换'])
  expect(catalogEntries('镜头与动态').map((t) => t.name)).toEqual([
    '图片多角度',
    '智能打光',
    '720全景图',
    '3D 导演台',
    '3D 渲染插件',
  ])
  expect(new Set(all.map((t) => t.id)).size).toBe(all.length)
  expect(all.map((t) => t.id)).toEqual(
    expect.arrayContaining([
      'trim',
      'frame',
      'grid-split',
      'crop',
      'portrait',
      'product-retouch',
      'hot-seller-replicate',
    ]),
  )
  expect(catalogEntries('精选', true).map((t) => t.id)).toContain('product-set')
  expect(catalogEntries('图片').map((t) => t.id)).toContain('enhance')
  expect(catalogEntries('视频').map((t) => t.id)).toContain('remake')
  expect(catalogEntries('视频').find((t) => t.id === 'video-editor')?.path).toBe(
    '/tools/video-editor',
  )
})
it('keeps motion capture out of the catalog, workbench and direct links', () => {
  expect(findUtility('motion-capture')).toBeUndefined()
  expect(all.map((t) => t.id)).not.toContain('motion-capture')
  expect(catalogEntries('精选', true).map((t) => t.id)).not.toContain('motion-capture')
  expect(all).toHaveLength(47)
  expect(findUtility('video-translate')).toBe('video-translate')
})
it('uses separate deep links, local artwork and a defined summary for every card', () => {
  for (const entry of all) {
    expect(catalogDescriptions[entry.id]).toBeTruthy()
    expect(
      ['public', '../../packages/ui/public'].some((base) => existsSync(base + entry.cover)),
    ).toBe(true)
  }
  for (const entry of all.filter((entry) => 'utility' in entry))
    expect(findUtility(entry.utility)).toBe(entry.id)
  for (const entry of all.filter((entry) => 'preset' in entry)) {
    expect(entry.path).toBe(
      ['product-swap', 'poster-remake'].includes(entry.id)
        ? '/tools/hot-seller-replicate'
        : '/marketing-studio',
    )
  }
  for (const bad of ['../../abc', 'toString', 'studio', '', null, ['director']])
    expect(findUtility(bad)).toBeUndefined()
})
