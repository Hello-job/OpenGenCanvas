import type { components } from '@opengencanvas/contracts'

export const FEISHU_CAPABILITIES: components['schemas']['FeishuCapability'][] = [
  'read_docx_link',
  'read_wiki_docx_link',
  'search_documents',
  'browse_files',
]
export const DOCUMENT_SCOPES = [
  'docx:document:readonly',
  'wiki:wiki:readonly',
  'offline_access',
  'search:docs:read',
  'space:document:retrieve',
  'drive:drive.metadata:readonly',
]

export function capabilityScopes(capabilities: string[]) {
  const wanted = new Set<string>()
  if (capabilities.length) wanted.add('offline_access')
  if (capabilities.includes('read_docx_link') || capabilities.includes('read_wiki_docx_link'))
    wanted.add('docx:document:readonly')
  if (capabilities.includes('read_wiki_docx_link')) wanted.add('wiki:wiki:readonly')
  if (capabilities.includes('search_documents')) {
    wanted.add('search:docs:read')
    wanted.add('drive:drive.metadata:readonly')
  }
  if (capabilities.includes('browse_files')) wanted.add('space:document:retrieve')
  return DOCUMENT_SCOPES.filter((scope) => wanted.has(scope))
}

export const permissionCatalog: components['schemas']['FeishuPermissionCatalog'] = {
  version: 'fixture-catalog',
  sourceUrl: 'https://open.feishu.cn/api/tools/scope/list',
  fetchedAt: '2026-11-05T00:00:00Z',
  entries: [
    ['docx:document:readonly', '文档读取', 'ccm', '云文档', 'user'],
    ['wiki:wiki:readonly', '知识库读取', 'ccm', '云文档', 'user'],
    ['offline_access', '保持登录', 'auth', '身份验证', 'user'],
    ['search:docs:read', '文档搜索', 'search', '搜索', 'user'],
    ['space:document:retrieve', '云盘浏览', 'ccm', '云文档', 'user'],
    ['drive:drive.metadata:readonly', '文件元数据', 'ccm', '云文档', 'user'],
    ['im:message:readonly', '读取消息', 'im', '消息与群组', 'user'],
    ['calendar:calendar.event:read', '读取日程', 'calendar', '日历', 'user'],
    ['contact:user.base:readonly', '读取通讯录', 'contact', '通讯录', 'user'],
    ['im:message:send_as_bot', '机器人发送消息', 'im', '消息与群组', 'tenant'],
  ].map(([scope, label, business, businessName, identity]) => ({
    scope,
    label,
    business,
    businessName,
    identities: [identity as 'user' | 'tenant'],
    offline: false,
    historical: false,
  })),
}
