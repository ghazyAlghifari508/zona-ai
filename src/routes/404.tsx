import { createFileRoute, notFound } from '@tanstack/react-router'
import { NotFoundView } from '@/components/layout/NotFoundView'

export const Route = createFileRoute('/404')({
  beforeLoad: () => {
    throw notFound()
  },
  component: NotFoundPage,
})

function NotFoundPage() {
  return <NotFoundView />
}
