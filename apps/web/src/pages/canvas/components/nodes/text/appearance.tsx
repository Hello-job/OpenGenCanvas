import { createElement, Fragment, type ReactNode } from 'react'
import type { TextBlock } from '@/pages/canvas/editor/nodes/text-document'

export const textContentClass =
  'text-sm leading-[1.7] wrap-anywhere whitespace-pre-wrap [&_h1]:font-bold [&_h2]:font-semibold [&_h3]:font-medium [&_hr]:my-3 [&_hr]:border-border-strong [&_ol]:list-decimal [&_ol]:pl-5 [&_ul]:list-disc [&_ul]:pl-5'

export function renderTextBlock(block: TextBlock): ReactNode {
  if (block.type === 'text' || block.type === 'hardBreak') {
    const content = block.type === 'hardBreak' ? <br /> : block.text
    return (
      block.marks?.reduce<ReactNode>(
        (child, mark) => createElement(mark.type === 'bold' ? 'strong' : 'em', null, child),
        content,
      ) ?? content
    )
  }
  const children = block.content?.map((child, index) => (
    <Fragment key={index}>{renderTextBlock(child)}</Fragment>
  ))
  switch (block.type) {
    case 'doc':
      return children
    case 'paragraph':
      return <p>{children?.length ? children : <br />}</p>
    case 'heading':
      return createElement(`h${block.attrs?.level ?? 1}`, null, children)
    case 'bulletList':
      return <ul>{children}</ul>
    case 'orderedList':
      return (
        <ol start={block.attrs?.start} type={block.attrs?.type ?? undefined}>
          {children}
        </ol>
      )
    case 'listItem':
      return <li>{children}</li>
    case 'horizontalRule':
      return <hr />
  }
}
