import { renderToStaticMarkup } from 'react-dom/server'
import { expect, it } from 'vitest'
import { Button } from '@opengencanvas/ui/components/ui/beui/button/base'
import { IconButton } from '@opengencanvas/ui/components/ui/button'
import { PromptInput } from '@/components/ui/beui/prompt-input'

it('keeps the white foreground on both tool and compact generation buttons', () => {
  const tool = renderToStaticMarkup(<Button variant="generate" disabled />)
  const compact = renderToStaticMarkup(<IconButton variant="brand" aria-label="生成" />)
  for (const markup of [tool, compact]) {
    expect(markup).toContain('bg-brand')
    expect(markup).toContain('text-brand-foreground')
    expect(markup).toContain('hover:bg-brand-hover')
    expect(markup).toContain('active:bg-brand-active')
  }
  expect(tool).toContain('disabled:bg-tool-fill')
  expect(compact).toContain('disabled:bg-secondary')
})

it('keeps normal submissions and the stop action neutral', () => {
  const generate = renderToStaticMarkup(<PromptInput value="创作" submitVariant="brand" />)
  expect(generate).toContain('bg-brand')
  for (const markup of [
    renderToStaticMarkup(<Button variant="primary" />),
    renderToStaticMarkup(<PromptInput value="对话" />),
    renderToStaticMarkup(<PromptInput submitVariant="brand" loading onStop={() => {}} />),
  ]) {
    expect(markup).toContain('bg-primary')
    expect(markup).not.toContain('bg-brand')
  }
})
