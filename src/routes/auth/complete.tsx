import { createFileRoute, useNavigate } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { BrandLogo } from '@/components/ui/BrandLogo'
import { trackAuthenticationResult } from '@/lib/analytics/analytics'
import { authClient } from '@/lib/auth/auth-client'
import { consumeAuthAttempt } from '@/lib/auth/auth-intent'

export const Route = createFileRoute('/auth/complete')({
  validateSearch: (search) => ({
    result: search.result === 'sign_up' ? 'sign_up' : 'login',
  }),
  component: AuthComplete,
})

function AuthComplete() {
  const { result } = Route.useSearch()
  const navigate = useNavigate()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let cancelled = false
    const complete = async () => {
      try {
        const sessionResult = await authClient.getSession()
        if (cancelled) return
        if (!sessionResult.data?.user) {
          await navigate({ to: '/auth/sign-in' })
          return
        }
        if (consumeAuthAttempt()) {
          trackAuthenticationResult(result === 'sign_up' ? 'sign_up' : 'login')
        }
        await navigate({ to: '/' })
      } catch {
        if (!cancelled) setFailed(true)
      }
    }

    void complete()
    return () => {
      cancelled = true
    }
  }, [navigate, result])

  return (
    <main className="flex min-h-screen items-center justify-center bg-pure-white px-4">
      <div className="text-center">
        <BrandLogo alt="ZonaLLM" size={40} className="mx-auto h-10 w-10" />
        <p
          role={failed ? 'alert' : 'status'}
          className="mt-4 text-[14px] text-graphite"
        >
          {failed
            ? 'Sesi belum dapat diverifikasi. Silakan coba masuk kembali.'
            : 'Memverifikasi sesi...'}
        </p>
        {failed && (
          <button
            type="button"
            onClick={() => void navigate({ to: '/auth/sign-in' })}
            className="mt-3 rounded-md bg-notion-blue px-3 py-2 text-[13px] font-medium text-pure-white"
          >
            Kembali ke halaman masuk
          </button>
        )}
      </div>
    </main>
  )
}
