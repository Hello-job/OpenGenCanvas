import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import { TodoList, type TodoItemStatus } from '@/components/ui/beui/todo-list'

describe('persistent task presentation', () => {
  it('counts only completed tasks and exposes all server states without editable checkboxes', () => {
    const statuses: TodoItemStatus[] = [
      'completed',
      'pending',
      'in-progress',
      'cancelled',
      'skipped',
      'failed',
      'blocked',
    ]
    const html = renderToStaticMarkup(
      <TodoList items={statuses.map((status) => ({ id: status, title: status, status }))} />,
    )
    expect(html).toContain('已完成 1 / 7 项')
    for (const label of ['已完成', '待开始', '进行中', '已取消', '已跳过', '失败', '待处理'])
      expect(html).toContain(label)
    expect(html).not.toContain('type="checkbox"')
    expect(html).toContain('aria-expanded="true"')
  })
})
