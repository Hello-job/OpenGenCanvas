import { expect, it } from 'vitest'
import {
  templatePrefix,
  templateValues,
  templateVariableIssue,
} from '@opengencanvas/client/lib/image-creations/templates'
import type { ImageTemplate } from '@opengencanvas/client/types/image-creations'

const template: ImageTemplate = {
  id: 'campaign',
  name: '海报',
  category: 'social',
  revision: 'published-2',
  prompt: 'Place {{subject}} in {{scene}}; preserve {{subject}}.',
  previewUrl: '/cover.png',
  variables: [
    { key: 'subject', label: '主体', defaultValue: 'cup', required: true, options: [] },
    {
      key: 'scene',
      label: '场景',
      defaultValue: 'garden',
      required: true,
      options: ['garden', 'studio'],
    },
  ],
}
it('uses published variable defaults and replaces every occurrence', () => {
  expect(templatePrefix(template)).toBe('Place cup in garden; preserve cup.')
})
it('applies user values without changing the published definition', () => {
  expect(templatePrefix(template, { subject: 'bottle', scene: 'studio' })).toBe(
    'Place bottle in studio; preserve bottle.',
  )
  expect(template.variables?.[0].defaultValue).toBe('cup')
})
it('does not interpret a variable value as another template expression', () => {
  expect(templatePrefix(template, { subject: '{{scene}}' })).toBe(
    'Place {{scene}} in garden; preserve {{scene}}.',
  )
})
it('keeps explicitly cleared fields empty and validates required values', () => {
  expect(templateValues(template, { subject: '' }).subject).toBe('')
  expect(templateVariableIssue(template, { subject: '' })).toBe('请填写主体')
})
it('rejects obsolete choices rather than silently substituting a current default', () => {
  expect(templateVariableIssue(template, { scene: 'retired' })).toBe('请重新选择场景')
})
it('supports historical templates without new metadata', () => {
  const old = { ...template, variables: undefined, prompt: 'original prompt' }
  expect(templatePrefix(old, {})).toBe('original prompt')
  expect(templateVariableIssue(old)).toBe('')
})
