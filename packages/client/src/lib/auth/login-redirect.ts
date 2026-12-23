import { studioSkill } from '../creative-studios'
import { productTools } from '../product-set/tools'
import {
  catalogGroups,
  findVideoWorkflow,
  findImageShortcut,
  shortcutResourceId,
} from '../tool-catalog'

const workspacePaths = new Set([
  '/account',
  '/connections',
  '/credits',
  '/integrations',
  '/teams',
  '/teams/',
  '/workbench',
  '/canvas',
  '/canvas/',
  '/explore',
  '/drama-studio',
  '/marketing-studio',
  '/assets',
  '/ai-tools',
  '/agent',
  '/studio',
  '/studio/',
  '/tools/image-generator',
  '/tools/video-generator',
  '/tools/image-remake',
  '/tools/image-makeover',
  '/tools/image-translate',
  '/tools/image-resize',
  '/tools/product-set',
  '/tools/detail-page',
  '/tools/hot-seller-replicate',
  '/tools/product-retouch',
  '/tools/product-recolor',
])

function isWorkspaceDestination(value: string) {
  const [path, query = ''] = value.split('?', 2)
  if (value.includes('#') || value.indexOf('?') !== value.lastIndexOf('?')) return false
  if (!workspacePaths.has(path) && !/^\/(canvas|studio|teams)\/[0-9a-f-]{36}$/i.test(path))
    return false
  const seen = new Set<string>()
  for (const [key, input] of new URLSearchParams(query)) {
    if (seen.has(key)) return false
    seen.add(key)
    if (
      (path === '/drama-studio' || path === '/marketing-studio') &&
      key === 'project' &&
      shortcutResourceId(input)
    )
      continue
    if (
      path === '/marketing-studio' &&
      key === 'tool' &&
      productTools.some((tool) => tool.id === input)
    )
      continue
    if (path === '/assets' && key === 'kind' && ['image', 'video', 'audio'].includes(input))
      continue
    if (path === '/tools/video-generator' && key === 'workflow' && findVideoWorkflow(input))
      continue
    if (path === '/ai-tools' && key === 'tool' && findImageShortcut(input)) continue
    if (path === '/ai-tools' && (key === 'result' || key === 'node') && shortcutResourceId(input))
      continue
    if (/^\/canvas\/[^/]+$/.test(path)) {
      if (key === 'fromStudio' && (input === 'marketing' || input === 'drama')) continue
      if (key === 'agentSession' && shortcutResourceId(input)) continue
      if (key === 'studioSkill' && studioSkill(input)) continue
      if ((key === 'fromTool' || key === 'edit') && findImageShortcut(input)) continue
      if (key === 'node' && shortcutResourceId(input)) continue
      if (key === 'category' && catalogGroups.some((group) => group === input)) continue
    }
    if (key === 'scopeId' && /^(team|personal):[a-z0-9_-]+$/i.test(input)) continue
    if (
      (path === '/ai-tools' || path.startsWith('/tools/')) &&
      key === 'category' &&
      catalogGroups.some((group) => group === input)
    )
      continue
    if (path === '/agent' && (key === 'skill' || key === 'session') && /^[a-z0-9_-]+$/i.test(input))
      continue
    return false
  }
  return true
}

// Only known application paths may survive a login redirect; origins come from deployment config.
export function loginReturnTo(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined
  if (isWorkspaceDestination(value)) return value
  return /^\/connect\/authorize\?request=[A-Za-z0-9_-]{43}$/.test(value) ||
    /^\/admin(?:\/[a-z-]+)*\/?(?:\?[^#\\]*)?$/.test(value)
    ? value
    : undefined
}

export function webHref(path: string) {
  return import.meta.env.VITE_WEB_ORIGIN
    ? new URL(path, import.meta.env.VITE_WEB_ORIGIN).href
    : path
}

export function adminHref(path = '/admin/') {
  return import.meta.env.VITE_ADMIN_ORIGIN
    ? new URL(path, import.meta.env.VITE_ADMIN_ORIGIN).href
    : path
}

export function workspaceReturnTo(path: string) {
  return loginReturnTo(path) ?? loginReturnTo(path.split('?')[0])
}

export function webLoginPath(pathname: string, search = '') {
  const target = workspaceReturnTo(pathname + search)
  return target ? `/login?returnTo=${encodeURIComponent(target)}` : '/login'
}

export function loginHref(returnTo: unknown = '/admin/') {
  return webHref(`/login?returnTo=${encodeURIComponent(loginReturnTo(returnTo) ?? '/admin/')}`)
}

export function loginDestination(returnTo?: unknown) {
  const path = loginReturnTo(returnTo)
  return path?.startsWith('/admin') ? adminHref(path) : (path ?? '/workbench')
}
