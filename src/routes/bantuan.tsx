import { createFileRoute } from '@tanstack/react-router'
import { useEffect } from 'react'
import { MarketingLayout } from '@/components/layout/MarketingLayout'
import { HelpSection } from '@/components/pricing/HelpSection'
import { authClient } from '@/lib/auth/auth-client'
import { publicPageHead } from '@/lib/seo/public-pages'
import { getOptionalSession } from '@/server/functions/session'

export const Route = createFileRoute('/bantuan')({
  head: () => publicPageHead('/bantuan'),
  staleTime: 60_000,
  loader: async () => {
    const session = await getOptionalSession()
    return { session }
  },
  component: BantuanPage,
})

function BantuanPage() {
  const loaderData = Route.useLoaderData()
  const serverSession = loaderData?.session
  const { data: clientSession, isPending } = authClient.useSession()

  useEffect(() => {
    if (serverSession && !clientSession) {
      authClient.hydrateSession(serverSession)
    }
  }, [serverSession, clientSession])

  const activeSession = clientSession ?? serverSession ?? null
  const authState = activeSession?.user
    ? 'authenticated'
    : isPending && !activeSession
      ? 'loading'
      : 'unauthenticated'

  return (
    <MarketingLayout
      user={activeSession?.user}
      authState={authState}
      title="Ada yang bisa kami bantu?"
      subtitle="Temukan jawaban atau hubungi tim kami. Kami siap membantu kamu memaksimalkan ZonaLLM."
    >
      <HelpSection />
    </MarketingLayout>
  )
}
