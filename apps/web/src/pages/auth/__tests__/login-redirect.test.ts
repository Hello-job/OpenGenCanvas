import { afterEach, expect, it, vi } from 'vitest'
import {
  loginReturnTo,
  loginDestination,
  loginHref,
  webHref,
  webLoginPath,
  adminHref,
} from '@opengencanvas/client/lib/auth/login-redirect'

it('preserves scoped workbench links, admin deep links and connector authorization destinations', () => {
  for (const path of [
    '/workbench',
    '/workbench?scopeId=team%3A00000000-0000-4000-8000-000000000043',
    '/workbench?scopeId=personal:abcd',
    '/ai-tools?category=%E5%9B%BE%E7%89%87',
    '/ai-tools?category=%E5%9B%BE%E7%89%87&tool=crop',
    '/ai-tools?tool=panorama',
    '/tools/video-generator?workflow=remake&category=%E8%A7%86%E9%A2%91',
    '/assets?kind=video',
    '/ai-tools?tool=crop&result=00000000-0000-4000-8000-000000000043&node=00000000-0000-4000-8000-000000000044',
    '/explore',
    '/agent?skill=image-remix',
    '/marketing-studio?project=17e114fb-1388-46a9-97c5-1dc2712c7955&tool=product-set',
    '/drama-studio?scopeId=team%3A123',
    '/tools/image-remake?scopeId=team%3A123',
    '/canvas/',
    '/admin',
    '/admin/',
    '/admin/models?connection=test',
    '/admin/settings/storage',
  ])
    expect(loginReturnTo(path)).toBe(path)
  const connector = `/connect/authorize?request=${'a'.repeat(43)}`
  expect(loginReturnTo(connector)).toBe(connector)
})

it('rejects external, protocol-relative and ambiguous destinations', () => {
  for (const path of [
    undefined,
    1,
    'https://evil.test',
    '//evil.test',
    '/admin//evil.test',
    '/administrator',
    '/tools/unknown',
    '/marketing-studio?project=bad',
    '/marketing-studio?tool=outside',
    '/ai-tools?category=paid',
    '/ai-tools?tool=unknown',
    '/tools/video-generator?workflow=unknown',
    '/tools/image-generator?workflow=edit',
    '/ai-tools?tool=crop&result=invalid',
    '/ai-tools?tool=crop&tool=cutout',
    '/workbench?tool=crop',
    '/explore?scopeId=team:1&scopeId=team:2',
    '/admin/../login',
    '/admin/\\evil.test',
    '/admin?x=\\evil.test',
    '/workbench/../admin',
    '/workbench?scopeId=team%3Aabc&returnTo=//evil.test',
  ])
    expect(loginReturnTo(path)).toBeUndefined()
})

afterEach(() => vi.unstubAllEnvs())

it('routes only validated admin paths to the configured independent origin', () => {
  vi.stubEnv('VITE_WEB_ORIGIN', 'http://127.0.0.1:3030')
  vi.stubEnv('VITE_ADMIN_ORIGIN', 'http://127.0.0.1:3031')
  expect(adminHref()).toBe('http://127.0.0.1:3031/admin/')
  expect(webHref('/account')).toBe('http://127.0.0.1:3030/account')
  expect(loginDestination('/admin/models?connection=a')).toBe(
    'http://127.0.0.1:3031/admin/models?connection=a',
  )
  expect(loginHref('/admin/models?connection=a')).toBe(
    'http://127.0.0.1:3030/login?returnTo=%2Fadmin%2Fmodels%3Fconnection%3Da',
  )
  for (const path of ['//evil.test', 'https://evil.test', '/admin/../evil', '/admin\\evil']) {
    expect(loginDestination(path)).toBe('/workbench')
  }
  expect(loginDestination()).toBe('/workbench')
  const connector = `/connect/authorize?request=${'a'.repeat(43)}`
  expect(loginDestination(connector)).toBe(connector)
})

it('retains same-origin deployments when separate origins are not configured', () => {
  vi.stubEnv('VITE_WEB_ORIGIN', '')
  vi.stubEnv('VITE_ADMIN_ORIGIN', '')
  expect(loginDestination('/admin/models')).toBe('/admin/models')
  expect(loginHref('/admin/models')).toBe('/login?returnTo=%2Fadmin%2Fmodels')
})

it('returns to a known private page and drops unsupported query parameters', () => {
  expect(webLoginPath('/account')).toBe('/login?returnTo=%2Faccount')
  expect(webLoginPath('/assets', '?kind=image')).toBe('/login?returnTo=%2Fassets%3Fkind%3Dimage')
  expect(webLoginPath('/credits', '?next=//evil.test')).toBe('/login?returnTo=%2Fcredits')
  expect(webLoginPath('//evil.test')).toBe('/login')
})
