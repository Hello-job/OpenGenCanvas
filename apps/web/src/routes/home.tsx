import { createFileRoute, redirect } from '@tanstack/react-router'

export const Route = createFileRoute('/home')({
  beforeLoad: ({ location }) => {
    throw redirect({
      href: `/${location.searchStr}${location.hash ? `#${location.hash}` : ''}`,
      replace: true,
      statusCode: 301,
    })
  },
})
