import {
  Analytics01Icon,
  Compass01Icon,
  Idea01Icon,
  SourceCodeIcon,
} from '@hugeicons/core-free-icons'
import { HugeiconsIcon } from '@hugeicons/react'
import { createFileRoute, Link } from '@tanstack/react-router'
import { useEffect, useRef, useState } from 'react'
import { Composer } from '@/components/chat/Composer'
import { GlobalNav } from '@/components/layout/GlobalNav'
import { WorkspaceShell } from '@/components/layout/WorkspaceShell'
import { authClient } from '@/lib/auth/auth-client'
import { isCompareSelectionValid } from '@/lib/chat/compare-selection'
import {
  saveGuestDraft,
  savePendingMessage,
  takeGuestDraft,
} from '@/lib/chat/guest-draft'
import { getDefaultSkillPreference } from '@/lib/chat/skill-preference'
import { getDefaultModelPreference } from '@/lib/models/preference'
import { homeStructuredData, publicPageHead } from '@/lib/seo/public-pages'
import { createConversation } from '@/server/functions/conversations'
import { getCreditBalanceFn } from '@/server/functions/credits'
import { getOptionalSession } from '@/server/functions/session'

const STARTERS = [
  {
    id: 'build',
    title: 'Build something',
    sub: 'Rancang produk, fitur, atau arsitektur aplikasi.',
    prompt: `Saya ingin merancang aplikasi SaaS manajemen inventaris berbasis AI untuk UMKM retail (toko baju & kelontong).

Tolong bantu susun:
1. Arsitektur sistem & teknologi stack yang scalable (frontend, backend, database, vector search).
2. Skema database PostgreSQL (tabel products, inventory_logs, reorder_alerts).
3. Alur rekomendasi restock otomatis menggunakan AI berbasis tren penjualan mingguan.
4. Rekomendasi UX flow ringkas untuk onboarding kasir dan pemilik toko.`,
    icon: SourceCodeIcon,
    iconClass: 'bg-sky-tint text-notion-blue',
  },
  {
    id: 'analyze',
    title: 'Analyze data & documents',
    sub: 'Bedah dokumen atau ringkas insight dari data kompleks.',
    prompt: `Berikut adalah ringkasan metrik kuartal terakhir dari startup e-commerce kami:
- GMV: Rp 4,2 Miliar (tumbuh 8% QoQ, target: 15%)
- Customer Acquisition Cost (CAC): Naik dari Rp 85.000 ke Rp 125.000
- Monthly Retention Rate M1: Turun dari 42% ke 31%
- Average Order Value (AOV): Rp 195.000 (naik 12%)

Analisis data di atas secara mendalam:
1. Temukan akar masalah (root cause) dari kenaikan CAC dan penurunan retensi.
2. 3 hipotesis bisnis mengapa AOV naik saat pertumbuhan GMV melambat.
3. Rekomendasi langkah taktis prioritas tinggi untuk 30 hari ke depan guna menstabilkan churn.`,
    icon: Analytics01Icon,
    iconClass: 'bg-danger-soft text-coral',
  },
  {
    id: 'research',
    title: 'Research a topic',
    sub: 'Susun riset yang lebih terarah dan mudah dipahami.',
    prompt: `Buat riset komparatif mendalam antara arsitektur pgvector (PostgreSQL) vs dedicated vector database (seperti Qdrant atau Pinecone) untuk aplikasi multi-tenant AI workspace.

Bahas dalam format laporan terstruktur:
1. Analisis performa latency query HNSW/IVFFlat pada skala 5 juta embedding vectors.
2. Kompleksitas operasional, biaya infrastruktur (RAM & storage), dan kemudahan backup.
3. Manajemen isolasi data multi-tenant (Row Level Security vs metadata filtering).
4. Matriks keputusan: kapan harus tetap di pgvector dan kapan wajib migrasi ke dedicated vector DB.`,
    icon: Compass01Icon,
    iconClass: 'bg-warning-soft text-warning-strong',
  },
  {
    id: 'review',
    title: 'Review an idea',
    sub: 'Bedah ide, UX, positioning, dan risiko produk.',
    prompt: `Saya punya ide produk: "TalentPulse", platform AI mock interview interaktif untuk developer software di Asia Tenggara, dengan feedback realtime pada code architecture dan komunikasi verbal dalam Bahasa Inggris & Indonesia.

Tolong review ide ini dari perspektif Product & VC:
1. Evaluasi Value Proposition & Keunikan dibanding alternatif umum (ChatGPT biasa / MockMate).
2. Identifikasi 3 risiko terbesar (teknis, monetisasi, dan akuisisi user).
3. Saran positioning & model monetisasi (Freemium, Pay-per-interview, atau B2B ke Bootcamp).
4. Fitur Minimum Viable Product (MVP) yang paling esensial untuk validasi pasar dalam 2 minggu.`,
    icon: Idea01Icon,
    iconClass: 'bg-info-soft text-on-tint',
  },
] as const

export const Route = createFileRoute('/')({
  head: () => ({
    ...publicPageHead('/'),
    scripts: [{ type: 'application/ld+json', children: homeStructuredData }],
  }),
  staleTime: 60_000,
  loader: async () => {
    const session = await getOptionalSession()
    const credit = session?.user ? await getCreditBalanceFn() : null
    return {
      session,
      creditBalance: credit?.balance ?? 0,
      planId: credit?.planId ?? 'free',
      entitlement: credit?.entitlement ?? null,
    }
  },
  component: ChatHome,
})

function ChatHome() {
  const navigate = Route.useNavigate()
  const loaderData = Route.useLoaderData()
  const serverSession = loaderData?.session
  const serverCredits = loaderData?.creditBalance ?? 0
  const planId = loaderData?.planId ?? 'free'
  const entitlement = loaderData?.entitlement ?? null
  const { data: clientSession, isPending } = authClient.useSession()

  // Hydrate Better Auth client store safely in effect
  useEffect(() => {
    if (serverSession && !clientSession) {
      authClient.hydrateSession(serverSession)
    }
  }, [serverSession, clientSession])

  // Active session: clientSession has priority if resolved, otherwise fallback to serverSession
  const activeSession = clientSession ?? serverSession ?? null

  type AuthStatus = 'loading' | 'authenticated' | 'unauthenticated'
  let authStatus: AuthStatus
  if (activeSession?.user) {
    authStatus = 'authenticated'
  } else if (serverSession === null || (!isPending && !clientSession?.user)) {
    authStatus = 'unauthenticated'
  } else {
    authStatus = 'loading'
  }
  const [draft, setDraft] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [signingIn, setSigningIn] = useState(false)
  const [authError, setAuthError] = useState<string | null>(null)
  const [composerKey, setComposerKey] = useState(0)
  const [selectedModel, setSelectedModel] = useState(() =>
    getDefaultModelPreference(),
  )
  const [selectedSkill, setSelectedSkill] = useState(() =>
    getDefaultSkillPreference(),
  )
  const [compareEnabled, setCompareEnabled] = useState(false)
  const [compareModelIds, setCompareModelIds] = useState<string[]>([])
  const [credits] = useState(serverCredits)
  // Keeps a draft saved for the OAuth round-trip from being wiped when the
  // composer clears after a guest send.
  const authDraftSavedRef = useRef(false)

  useEffect(() => {
    const restored = takeGuestDraft()
    if (!restored) return
    setDraft(restored)
    // Keep the restored draft available across reloads until edited or cleared.
    saveGuestDraft(restored)
  }, [])

  const handleDraftChange = (value: string) => {
    setDraft(value)
    if (!value) {
      if (!authDraftSavedRef.current) saveGuestDraft('')
      return
    }
    authDraftSavedRef.current = false
    saveGuestDraft(value)
  }

  const signIn = async (content?: string) => {
    const draftToSave = content ?? draft
    if (draftToSave) {
      authDraftSavedRef.current = true
      saveGuestDraft(draftToSave)
    }
    setSigningIn(true)
    setAuthError(null)
    try {
      const result = await authClient.signIn.social({
        provider: 'google',
        callbackURL: '/',
      })
      if (result.error)
        setAuthError(result.error.message ?? 'Gagal memulai login.')
    } catch {
      setAuthError('Gagal memulai login. Coba lagi.')
    } finally {
      setSigningIn(false)
    }
  }

  const handleSend = async (
    content: string,
    modelId: string,
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch = false,
    artifactMentions?: unknown[],
  ) => {
    if (!activeSession?.user) {
      await signIn(content)
      return
    }
    setSubmitting(true)
    try {
      const conversation = await createConversation({
        data: { mode: 'normal', modelId },
      })
      savePendingMessage({
        conversationId: conversation.id,
        content,
        modelId,
        skillId,
        enableWebSearch,
        attachmentIds,
        artifactMentions,
      })
      await navigate({
        to: '/chat/$conversationId',
        params: { conversationId: conversation.id },
      })
    } catch (err) {
      console.error('Failed to start conversation:', err)
      setAuthError('Gagal membuat percakapan baru. Silakan coba lagi.')
    } finally {
      setSubmitting(false)
    }
  }

  const handleSendCompare = async (
    content: string,
    modelIds: string[],
    skillId: string,
    attachmentIds?: string[],
    enableWebSearch = false,
    artifactMentions?: unknown[],
  ) => {
    if (!isCompareSelectionValid(modelIds)) return
    if (!activeSession?.user) {
      await signIn(content)
      return
    }
    setSubmitting(true)
    try {
      const conversation = await createConversation({
        data: { mode: 'compare', modelId: modelIds[0] ?? 'auto' },
      })
      savePendingMessage({
        conversationId: conversation.id,
        content,
        modelId: modelIds[0] ?? 'auto',
        modelIds,
        skillId,
        enableWebSearch,
        attachmentIds,
        artifactMentions,
      })
      await navigate({
        to: '/chat/$conversationId',
        params: { conversationId: conversation.id },
      })
    } catch (err) {
      console.error('Failed to start compare conversation:', err)
      setAuthError('Gagal membuat percakapan compare. Silakan coba lagi.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <WorkspaceShell
      credits={credits}
      planId={planId}
      entitlement={entitlement}
      authState={authStatus}
      user={activeSession?.user}
      signingIn={signingIn}
      onSignIn={() => void signIn()}
      onNewChat={() => {
        authDraftSavedRef.current = false
        saveGuestDraft('')
        setDraft('')
        setAuthError(null)
        setSelectedModel(getDefaultModelPreference())
        setSelectedSkill(getDefaultSkillPreference())
        setComposerKey((current) => current + 1)
      }}
      onSelectConversation={(conversationId) => {
        void navigate({
          to: '/chat/$conversationId',
          params: { conversationId },
        })
      }}
    >
      <header className="workspace-header flex shrink-0 items-center justify-end px-3 pl-14 lg:px-6">
        <GlobalNav
          user={activeSession?.user}
          authState={authStatus}
          onSignIn={() => void signIn()}
          signingIn={signingIn}
          mode="app"
          className="flex min-w-0 items-center gap-2 sm:gap-3"
        />
      </header>
      <div className="zona-scroll flex min-h-0 flex-1 flex-col overflow-y-auto p-3 sm:p-4 lg:p-6">
        <div className="mx-auto flex min-h-full w-full max-w-[920px] flex-col justify-between">
          <div className="flex flex-1 items-center justify-center py-2 sm:px-4">
            <div className="w-full max-w-[820px] px-1 sm:px-4">
              <div className="flex flex-col items-center text-center">
                <h1 className="text-[clamp(26px,3.6vw,36px)] leading-[1.2] font-bold tracking-[-0.03em] text-ink">
                  ZonaLLM — Chat AI multi-model
                </h1>
                <p className="mt-2.5 max-w-[620px] font-editorial text-[16px] leading-[1.5] text-graphite">
                  Bandingkan jawaban berbagai model AI, lakukan riset dengan
                  pencarian web, coding, dan eksplorasi visualisasi interaktif.
                </p>
              </div>
              <div className="mt-4 sm:mt-6 grid grid-cols-1 gap-2 sm:gap-2.5 sm:grid-cols-2">
                {STARTERS.map((starter) => (
                  <button
                    key={starter.id}
                    type="button"
                    data-testid={`starter-${starter.id}`}
                    onClick={() => {
                      authDraftSavedRef.current = false
                      saveGuestDraft(starter.prompt)
                      setDraft(starter.prompt)
                      setComposerKey((current) => current + 1)
                    }}
                    className="flex min-h-[92px] sm:min-h-[104px] flex-col items-start justify-between rounded-lg border border-hairline bg-pure-white p-3 sm:p-4 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-hairline-strong"
                  >
                    <span
                      className={`flex h-[30px] w-[30px] items-center justify-center rounded-full ${starter.iconClass}`}
                    >
                      <HugeiconsIcon
                        icon={starter.icon}
                        size={15}
                        strokeWidth={1.75}
                        aria-hidden="true"
                      />
                    </span>
                    <span className="mt-3 block">
                      <span className="block text-[14px] font-semibold leading-[1.35] text-ink">
                        {starter.title}
                      </span>
                      <span className="mt-1 block text-[12px] leading-[1.4] text-stone">
                        {starter.sub}
                      </span>
                    </span>
                  </button>
                ))}
              </div>
              <div className="mt-5" data-analytics-consent-anchor="">
                <Composer
                  key={composerKey}
                  placement="inline"
                  guest={authStatus === 'unauthenticated'}
                  onSignIn={() => void signIn(draft)}
                  initialContent={draft}
                  onDraftChange={handleDraftChange}
                  isStreaming={submitting}
                  autoFocusInput
                  credits={credits}
                  planId={planId}
                  modelValue={selectedModel}
                  onModelChange={setSelectedModel}
                  skillValue={selectedSkill}
                  onSkillChange={setSelectedSkill}
                  compareEnabled={compareEnabled}
                  onCompareEnabledChange={setCompareEnabled}
                  compareModelIds={compareModelIds}
                  onCompareModelIdsChange={setCompareModelIds}
                  onSend={handleSend}
                  onSendCompare={handleSendCompare}
                />
              </div>
              {authStatus === 'unauthenticated' && (
                <nav
                  aria-label="Informasi ZonaLLM"
                  className="mt-3 flex flex-wrap justify-center gap-4 text-[13px] text-graphite"
                >
                  <Link to="/pricing">Harga &amp; Paket</Link>
                  <Link to="/faq">FAQ</Link>
                  <Link to="/bantuan">Bantuan</Link>
                  <Link to="/privasi">Privasi</Link>
                </nav>
              )}
              {authError && (
                <p
                  role="alert"
                  className="mt-3 text-center text-[13px] text-ink"
                >
                  {authError}
                </p>
              )}
              {authStatus === 'unauthenticated' && (
                <p className="mt-3 text-center text-[13px] text-graphite">
                  Pesanmu tetap tersimpan saat kamu masuk.
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </WorkspaceShell>
  )
}
