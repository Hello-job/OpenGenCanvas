import { expect, it } from 'vitest'
import {
  imageStyleIssue,
  imageStylePromptLength,
  imageToolUserPrompt,
} from '@/lib/image-tool/styles'
import { imageToolIssue } from '@/lib/image-tool/generation'
import { imageToolReuse } from '@tests/fixtures/image-tool'
import { builtinModels } from '@tests/fixtures/models'
import { selectModel } from '@opengencanvas/client/lib/models/parameters'
import type { ImageStyle } from '@opengencanvas/client/types/image-tool'

const style: ImageStyle = {
  id: 'watercolor',
  name: '水彩',
  category: 'illustration',
  revision: 'frozen-v1',
  promptOverhead: 29,
  previewUrl: '/image-styles/watercolor.webp',
  sourceName: 'OpenGenCanvas',
  license: 'Project',
}

it('composes the quote exactly once while preserving literal replacement tokens and user input', () => {
  const prompt = '  flowers $& {prompt}  '
  expect(imageStylePromptLength(prompt, style)).toBe([...prompt.trim()].length + 29)
  const task = {
    ...imageToolReuse.task,
    style,
    prompt: prompt.trim(),
    userPrompt: prompt.trim(),
  }
  expect(imageToolUserPrompt(task)).toBe('flowers $& {prompt}')
  expect(imageToolUserPrompt(imageToolReuse.task)).toBe(imageToolReuse.task.prompt)
})

it('requires an explicit choice when a historical style has changed or been removed', () => {
  expect(imageStyleIssue(style, [{ ...style, revision: 'current-v2' }])).toContain('风格已更新')
  expect(imageStyleIssue(style, [])).toContain('原风格已不可用')
  expect(imageStyleIssue(style, undefined)).toContain('尚未读取')
  expect(imageStyleIssue(style, [style])).toBe('')
  expect(style.revision).toBe('frozen-v1')
})

it('requires a subject and counts the composed prompt against the model limit', () => {
  const model = { ...builtinModels[0], promptLimit: 30, minImages: 0 }
  const settings = selectModel(undefined, model)
  expect(imageToolIssue(model, settings, '', 0, imageStylePromptLength('', style))).toBe(
    '请输入提示词',
  )
  expect(
    imageToolIssue(model, settings, 'flowers', 0, imageStylePromptLength('flowers', style)),
  ).toBe('提示词超过模型上限')
})

it('keeps an empty original ecommerce brief empty when copying a generated recipe', () => {
  const task = {
    ...imageToolReuse.task,
    userPrompt: undefined,
    productSet: {
      platform: 'amazon' as const,
      language: 'en' as const,
      mode: 'smart' as const,
      white: 1,
      scene: 2,
      selling: 2,
      detail: 2,
      batchId: 'batch',
      shot: 'white' as const,
      index: 1,
      total: 7,
      revision: 'product-set-v1',
    },
  }
  expect(imageToolUserPrompt(task)).toBe('')
})

it('restores free-image input while keeping a template-only prefix out of the user prompt', () => {
  const imageTemplate = {
    id: 'free',
    name: '自由创作',
    revision: 'free-v1',
    prompt: '',
    category: 'photography',
    previewUrl: '',
  }
  const task = { ...imageToolReuse.task, userPrompt: undefined, imageTemplate, prompt: '原始输入' }
  expect(imageToolUserPrompt(task)).toBe('原始输入')
  expect(
    imageToolUserPrompt({ ...task, imageTemplate: { ...imageTemplate, prompt: '模板构图' } }),
  ).toBe('')
})
