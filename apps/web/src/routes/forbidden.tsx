import { createFileRoute, Link } from '@tanstack/react-router'
export const Route = createFileRoute('/forbidden')({
  component: () => (
    <main className="px-[30px] py-[60px] [&_h1]:mb-5 [&_h1]:text-sm">
      <h1>无权访问</h1>
      <Link to="/workbench">返回工作台</Link>
    </main>
  ),
})
