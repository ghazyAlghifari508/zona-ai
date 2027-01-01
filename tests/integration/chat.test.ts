/**
 * @vitest-environment node
 */

import { and, eq, inArray, ne, sql } from 'drizzle-orm'
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { setSkillAvailabilityOverridesForTesting } from '../../src/lib/chat/skill-availability'
import { db } from '../../src/lib/db/index'
import {
  conversations,
  creditTransactions,
  generationRuns,
  messages,
  modelCatalog,
  modelSettings,
  usageRecords,
  users,
} from '../../src/lib/db/schema'
import { env } from '../../src/lib/env.server'
import { sendMessageCore } from '../../src/server/core/chat'

const mockState = vi.hoisted(() => ({
  titleFailure: false,
  streamOverrides: [] as Array<(opts: Record<string, unknown>) => unknown>,
}))

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai')
  return {
    ...actual,
    streamText: vi.fn((opts: Record<string, unknown>) => {
      const onFinish = opts.onFinish as
        | ((o: unknown) => Promise<void>)
        | undefined
      const onChunk = opts.onChunk as (() => void) | undefined
      const isTitleCall = String(opts.system ?? '').includes(
        'You generate the short title',
      )
      if (!isTitleCall && mockState.streamOverrides.length > 0) {
        const override = mockState.streamOverrides.shift()
        if (override) return override(opts)
      }
      const fakeText = isTitleCall
        ? 'Judul AI Otomatis'
        : 'Hello mocked response'
      const fakeUsage = { inputTokens: 5, outputTokens: 10, totalTokens: 15 }
      if (isTitleCall && mockState.titleFailure) {
        return { text: Promise.reject(new Error('router down')) }
      }
      if (onChunk) onChunk()
      if (onFinish) {
        setTimeout(() => {
          void onFinish({
            text: fakeText,
            usage: fakeUsage,
            finishReason: 'stop',
            reasoningText: undefined,
          })
        }, 20)
      }
      const fakeStream = new ReadableStream({
        start(controller) {
          controller.enqueue('Hello mocked ')
          controller.enqueue('response')
          controller.close()
        },
      })
      return {
        text: Promise.resolve(fakeText),
        stream: fakeStream,
        toUIMessageStreamResponse: (init?: {
          headers?: Record<string, string>
        }) => {
          return new Response(fakeText, { headers: init?.headers })
        },
        toTextStreamResponse: () => new Response(fakeText),
      }
    }),
  }
})

const mockUserId = 'test-user-chat'
const mockUserId2 = 'test-user-chat-2'

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: vi.fn(async (req: Request) => {
    // Default to mockUserId, but we can inspect request headers to decide? For now return mockUserId
    // If test sets header x-test-user, use that
    const testUser = (req as unknown as { headers: Headers })?.headers?.get(
      'x-test-user',
    )
    if (testUser)
      return { user: { id: testUser, email: `${testUser}@example.com` } }
    return { user: { id: mockUserId, email: 'test1@example.com' } }
  }),
}))

describe('generation_runs schema', () => {
  it('has generation_runs table', async () => {
    const r = await db.execute(
      sql`SELECT to_regclass('public.generation_runs') as cls`,
    )
    const rows = Array.isArray(r)
      ? r
      : (r as unknown as { rows: unknown[] }).rows
    const val = (rows[0] as { cls: string | null }).cls
    expect(val).toBe('generation_runs')
  })
  it('has credit_transactions table', async () => {
    const r = await db.execute(
      sql`SELECT to_regclass('public.credit_transactions') as cls`,
    )
    const rows = Array.isArray(r)
      ? r
      : (r as unknown as { rows: unknown[] }).rows
    const val = (rows[0] as { cls: string | null }).cls
    expect(val).toBe('credit_transactions')
  })
  it('has usage_records table', async () => {
    const r = await db.execute(
      sql`SELECT to_regclass('public.usage_records') as cls`,
    )
    const rows = Array.isArray(r)
      ? r
      : (r as unknown as { rows: unknown[] }).rows
    const val = (rows[0] as { cls: string | null }).cls
    expect(val).toBe('usage_records')
  })
})

describe('sendMessage integration', () => {
  beforeEach(async () => {
    mockState.streamOverrides.length = 0
    await db
      .delete(creditTransactions)
      .where(eq(creditTransactions.userId, mockUserId))
    await db
      .delete(creditTransactions)
      .where(eq(creditTransactions.userId, mockUserId2))
    await db.delete(usageRecords).where(eq(usageRecords.userId, mockUserId))
    const convs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, mockUserId))
    for (const c of convs) {
      await db.delete(messages).where(eq(messages.conversationId, c.id))
      await db
        .delete(generationRuns)
        .where(eq(generationRuns.conversationId, c.id))
      await db.delete(conversations).where(eq(conversations.id, c.id))
    }
    const convs2 = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, mockUserId2))
    for (const c of convs2) {
      await db.delete(messages).where(eq(messages.conversationId, c.id))
      await db
        .delete(generationRuns)
        .where(eq(generationRuns.conversationId, c.id))
      await db.delete(conversations).where(eq(conversations.id, c.id))
    }
    await db.delete(users).where(eq(users.id, mockUserId))
    await db.delete(users).where(eq(users.id, mockUserId2))

    await db.insert(users).values({
      id: mockUserId,
      email: 'test1@example.com',
      name: 'Test1',
      credits: 100,
      planId: 'pro',
    } as never)
    await db.insert(users).values({
      id: mockUserId2,
      email: 'test2@example.com',
      name: 'Test2',
      credits: 100,
      planId: 'pro',
    } as never)
    vi.clearAllMocks()
  })

  afterAll(async () => {
    await db
      .delete(creditTransactions)
      .where(eq(creditTransactions.userId, mockUserId))
    await db
      .delete(creditTransactions)
      .where(eq(creditTransactions.userId, mockUserId2))
    await db.delete(usageRecords).where(eq(usageRecords.userId, mockUserId))
    const convs = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, mockUserId))
    for (const c of convs) {
      await db.delete(messages).where(eq(messages.conversationId, c.id))
      await db
        .delete(generationRuns)
        .where(eq(generationRuns.conversationId, c.id))
      await db.delete(conversations).where(eq(conversations.id, c.id))
    }
    const convs2 = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, mockUserId2))
    for (const c of convs2) {
      await db.delete(messages).where(eq(messages.conversationId, c.id))
      await db
        .delete(generationRuns)
        .where(eq(generationRuns.conversationId, c.id))
      await db.delete(conversations).where(eq(conversations.id, c.id))
    }
    await db.delete(users).where(eq(users.id, mockUserId))
    await db.delete(users).where(eq(users.id, mockUserId2))
  })

  it('deducts the resolved auto reasoning route cost + creates generation_runs', async () => {
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    // Import and re-mock getAuthSession to return mockUserId for this request
    const sessionMod = await import('../../src/lib/auth/session')
    vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'test1@example.com' },
    } as never)
    const response = (await sendMessageCore({
      data: {
        modelId: 'auto',
        content: 'selesaikan persamaan x^2+3x=10 langkah demi langkah',
        skillId: 'none',
      },
      request,
    })) as unknown as Response
    expect(response).toBeInstanceOf(Response)
    await response.text().catch(() => {})
    await new Promise((r) => setTimeout(r, 120))
    // Scope to this test user's conversations (parallel suites also insert auto runs)
    const myConvs = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(eq(conversations.userId, mockUserId))
    const myConvIds = myConvs.map((c) => c.id)
    const gens = await db
      .select()
      .from(generationRuns)
      .where(
        and(
          eq(generationRuns.modelId, 'auto'),
          inArray(generationRuns.conversationId, myConvIds),
        ),
      )
    expect(gens.length).toBeGreaterThan(0)
    const gen = gens[gens.length - 1]
    expect(gen.status).toBe('completed')
    const routed = await db
      .select({
        credit: modelCatalog.creditCostMax,
        profile: modelCatalog.routingProfile,
      })
      .from(modelCatalog)
      .innerJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
      .where(
        and(
          eq(modelCatalog.routerModelId, gen.routerModelId),
          eq(modelSettings.status, 'active'),
        ),
      )
      .limit(1)
    const route = routed[0]
    if (!route) {
      throw new Error(
        `Auto route ${gen.routerModelId} is not an active catalog route`,
      )
    }
    expect(route.profile).toBe('reasoning')
    const txs = await db
      .select()
      .from(creditTransactions)
      .where(eq(creditTransactions.userId, mockUserId))
    const usageTx = txs.find((t) => t.amount === -route.credit)
    expect(usageTx).toBeDefined()
    expect(usageTx?.balanceAfter).toBe(100 - route.credit)
    const [user] = await db.select().from(users).where(eq(users.id, mockUserId))
    expect(user.credits).toBe(100 - route.credit)
  }, 15_000)

  it('throws 402 if insufficient for premium', async () => {
    await db.update(users).set({ credits: 0 }).where(eq(users.id, mockUserId))
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const sessionMod = await import('../../src/lib/auth/session')
    vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'test1@example.com' },
    } as never)
    await expect(
      sendMessageCore({
        data: {
          modelId: 'cx/gpt-6.2-sol',
          content: 'hello premium',
          skillId: 'none',
        },
        request,
      }) as unknown as Promise<Response>,
    ).rejects.toMatchObject({ status: 402 })
    const [user] = await db.select().from(users).where(eq(users.id, mockUserId))
    expect(user.credits).toBe(0)
  })

  it('rejects premium inference for free accounts without consuming credits', async () => {
    await db
      .update(users)
      .set({ planId: 'free' })
      .where(eq(users.id, mockUserId))
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const sessionMod = await import('../../src/lib/auth/session')
    vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'test1@example.com' },
    } as never)
    await expect(
      sendMessageCore({
        data: {
          modelId: 'cx/gpt-6.2-sol',
          content: 'hello premium',
          skillId: 'none',
        },
        request,
      }) as unknown as Promise<Response>,
    ).rejects.toMatchObject({ status: 403, code: 'ERR-022' })
    const [user] = await db.select().from(users).where(eq(users.id, mockUserId))
    expect(user.credits).toBe(100)
    expect(user.planId).toBe('free')
  })

  it('rejects disabled skills before credits or generation side effects', async () => {
    setSkillAvailabilityOverridesForTesting({ checklist: false, 'prd-plan': false })
    try {
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const sessionMod = await import('../../src/lib/auth/session')
      vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
        user: { id: mockUserId, email: 'test1@example.com' },
      } as never)
      await expect(
        sendMessageCore({
          data: {
            modelId: 'auto',
            content: 'buat checklist',
            skillId: 'checklist',
          },
          request,
        }) as unknown as Promise<Response>,
      ).rejects.toMatchObject({ code: 'ERR-SKILL-DISABLED' })

      vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
        user: { id: mockUserId, email: 'test1@example.com' },
      } as never)
      const { sendCompareMessageCore } = await import(
        '../../src/server/core/chat'
      )
      await expect(
        sendCompareMessageCore({
          data: {
            modelIds: ['gcli/grok-4.7', 'cx/gpt-6.2-sol'],
            content: 'buat prd',
            skillId: 'prd-plan',
          },
          request,
        }) as unknown as Promise<Response>,
      ).rejects.toMatchObject({ code: 'ERR-SKILL-DISABLED' })

      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      const convs = await db
        .select()
        .from(conversations)
        .where(eq(conversations.userId, mockUserId))
      expect(user.credits).toBe(100)
      expect(convs).toHaveLength(0)
    } finally {
      setSkillAvailabilityOverridesForTesting({
        checklist: true,
        'prd-plan': true,
        'agent-skill': true,
      })
    }
  })

  it('rejects a premium model in Compare Mode for free accounts', async () => {
    await db
      .update(users)
      .set({ planId: 'free' })
      .where(eq(users.id, mockUserId))
    const modelCatalogModule = await import(
      '../../src/server/core/model-catalog'
    )
    const { getFixtureEligibleModel } = await import('./catalog-fixtures')
    const eligibleSpy = vi
      .spyOn(modelCatalogModule, 'getEligibleModel')
      .mockImplementation(async (id: string) => getFixtureEligibleModel(id))
    try {
      const { sendCompareMessageCore } = await import(
        '../../src/server/core/chat'
      )
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const sessionMod = await import('../../src/lib/auth/session')
      vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
        user: { id: mockUserId, email: 'test1@example.com' },
      } as never)
      await expect(
        sendCompareMessageCore({
          data: {
            modelIds: ['gcli/grok-4.7', 'cx/gpt-6.2-sol'],
            content: 'compare premium',
            skillId: 'none',
          },
          request,
        }) as unknown as Promise<Response>,
      ).rejects.toMatchObject({ status: 403, code: 'ERR-022' })
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      expect(user.credits).toBe(100)
    } finally {
      eligibleSpy.mockRestore()
    }
  })

  it('throws 403 if accessing other user conversation', async () => {
    const [conv] = await db
      .insert(conversations)
      .values({
        id: crypto.randomUUID(),
        userId: mockUserId2,
        title: 'other user conv',
      } as never)
      .returning()
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const sessionMod = await import('../../src/lib/auth/session')
    vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'test1@example.com' },
    } as never)
    await expect(
      sendMessageCore({
        data: {
          modelId: 'auto',
          content: 'halo',
          skillId: 'none',
          conversationId: conv.id,
        },
        request,
      }) as unknown as Promise<Response>,
    ).rejects.toMatchObject({ status: 403 })
  })

  it('auto-titles a new conversation from the AI answer and advances updatedAt', async () => {
    const previousUpdatedAt = new Date('2026-01-01T00:00:00Z')
    const [conversation] = await db
      .insert(conversations)
      .values({
        userId: mockUserId,
        title: 'New Chat',
        updatedAt: previousUpdatedAt,
      })
      .returning()
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const response = await sendMessageCore({
      data: {
        conversationId: conversation.id,
        modelId: 'auto',
        content: 'Judul otomatis\nbaris kedua',
        skillId: 'none',
      },
      request,
    })
    await response.text()
    await vi.waitFor(async () => {
      const [updated] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, conversation.id))
      expect(updated.title).toBe('Judul AI Otomatis')
      expect(updated.updatedAt?.getTime()).toBeGreaterThan(
        previousUpdatedAt.getTime(),
      )
    })
  })

  it('falls back to the first-line placeholder when AI titling fails', async () => {
    mockState.titleFailure = true
    const previousUpdatedAt = new Date('2026-01-01T00:00:00Z')
    const [conversation] = await db
      .insert(conversations)
      .values({
        userId: mockUserId,
        title: 'New Chat',
        updatedAt: previousUpdatedAt,
      })
      .returning()
    const { sendMessageCore } = await import('../../src/server/core/chat')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const response = await sendMessageCore({
      data: {
        conversationId: conversation.id,
        modelId: 'auto',
        content: 'Judul otomatis\nbaris kedua',
        skillId: 'none',
      },
      request,
    })
    await response.text()
    await vi.waitFor(async () => {
      const [updated] = await db
        .select()
        .from(conversations)
        .where(eq(conversations.id, conversation.id))
      expect(updated.title).toBe('Judul otomatis')
      expect(updated.updatedAt?.getTime()).toBeGreaterThan(
        previousUpdatedAt.getTime(),
      )
    })
  })

  it('settles a stalled single-AI stream at the idle deadline with ERR-004 and one refund', async () => {
    const originalTimeout = env.GENERATION_TIMEOUT_MS
    env.GENERATION_TIMEOUT_MS = 150
    let capturedSignal: AbortSignal | undefined
    try {
      mockState.streamOverrides.push((opts) => {
        capturedSignal = opts.abortSignal as AbortSignal
        const stalled = new ReadableStream<Uint8Array>({
          start() {},
          cancel() {
            return Promise.withResolvers<void>().promise
          },
        })
        return {
          text: Promise.resolve(''),
          toUIMessageStreamResponse: (init?: {
            headers?: Record<string, string>
          }) =>
            new Response(stalled, {
              headers: {
                ...(init?.headers ?? {}),
                'Content-Type': 'text/event-stream',
              },
            }),
        }
      })
      const [conversation] = await db
        .insert(conversations)
        .values({
          id: crypto.randomUUID(),
          userId: mockUserId,
          title: 'Stall deadline test',
        } as never)
        .returning()
      const { sendMessageCore } = await import('../../src/server/core/chat')
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const response = await sendMessageCore({
        data: {
          conversationId: conversation.id,
          modelId: 'tokenharbor/mimo-v2.6-flash:free',
          content: 'stalled single generation',
          skillId: 'none',
        },
        request,
      })
      expect(response).toBeInstanceOf(Response)
      const body = await response.text()

      expect(body).toContain('"type":"generation-error"')
      expect(body).toContain('"code":"ERR-004"')
      expect(capturedSignal?.aborted).toBe(true)

      const gens = await db
        .select()
        .from(generationRuns)
        .where(eq(generationRuns.conversationId, conversation.id))
      expect(gens).toHaveLength(1)
      expect(gens[0].status).toBe('failed')
      expect(gens[0].error).toMatchObject({ code: 'ERR-004' })

      const txs = await db
        .select()
        .from(creditTransactions)
        .where(eq(creditTransactions.userId, mockUserId))
      const usage = txs.filter((tx) => tx.type === 'usage')
      const refunds = txs.filter((tx) => tx.type === 'refund')
      expect(usage).toHaveLength(1)
      expect(usage[0].amount).toBeLessThan(0)
      expect(refunds).toHaveLength(1)
      expect(refunds[0].amount).toBe(-(usage[0].amount ?? 0))
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      expect(user.credits).toBe(100)
    } finally {
      env.GENERATION_TIMEOUT_MS = originalTimeout
    }
  }, 15000)

  it('keeps a slow but alive single-AI stream alive past the idle timeout', async () => {
    const originalTimeout = env.GENERATION_TIMEOUT_MS
    env.GENERATION_TIMEOUT_MS = 350
    let capturedSignal: AbortSignal | undefined
    try {
      const pieces = ['Halo ', 'dunia ', 'dari ', 'stream ', 'yang ', 'lambat']
      const fullText = pieces.join('')
      mockState.streamOverrides.push((opts) => {
        capturedSignal = opts.abortSignal as AbortSignal
        const onChunk = opts.onChunk as
          | ((event: { chunk: { type: string; text: string } }) => void)
          | undefined
        const onFinish = opts.onFinish as
          | ((result: unknown) => Promise<void>)
          | undefined
        const encoder = new TextEncoder()
        const stream = new ReadableStream<Uint8Array>({
          async start(controller) {
            for (const piece of pieces) {
              // Real timer is intentional: this DB-backed integration test
              // exercises the real idle deadline resetting on live chunks.
              const { promise: gap, resolve: releaseGap } =
                Promise.withResolvers<void>()
              setTimeout(releaseGap, 100)
              await gap
              if (capturedSignal?.aborted) {
                controller.error(new Error('aborted'))
                return
              }
              onChunk?.({ chunk: { type: 'text-delta', text: piece } })
              controller.enqueue(
                encoder.encode(
                  `data: ${JSON.stringify({ type: 'text-delta', id: '0', delta: piece })}\n\n`,
                ),
              )
            }
            await onFinish?.({
              text: fullText,
              usage: { inputTokens: 5, outputTokens: 10, totalTokens: 15 },
              finishReason: 'stop',
              reasoningText: undefined,
            })
            controller.enqueue(encoder.encode('data: {"type":"finish"}\n\n'))
            controller.close()
          },
        })
        return {
          text: Promise.resolve(fullText),
          stream,
          toUIMessageStreamResponse: (init?: {
            headers?: Record<string, string>
          }) =>
            new Response(stream, {
              headers: {
                ...(init?.headers ?? {}),
                'Content-Type': 'text/event-stream',
              },
            }),
        }
      })
      const [conversation] = await db
        .insert(conversations)
        .values({
          id: crypto.randomUUID(),
          userId: mockUserId,
          title: 'Slow alive test',
        } as never)
        .returning()
      const { sendMessageCore } = await import('../../src/server/core/chat')
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const response = await sendMessageCore({
        data: {
          conversationId: conversation.id,
          modelId: 'tokenharbor/mimo-v2.6-flash:free',
          content: 'slow but alive generation',
          skillId: 'none',
        },
        request,
      })
      const body = await response.text()

      for (const piece of pieces) {
        expect(body).toContain(piece)
      }
      expect(body).not.toContain('"type":"generation-error"')
      expect(body).not.toContain('"code":"ERR-004"')
      expect(capturedSignal?.aborted).toBe(false)

      const gens = await db
        .select()
        .from(generationRuns)
        .where(eq(generationRuns.conversationId, conversation.id))
      expect(gens).toHaveLength(1)
      expect(gens[0].status).toBe('completed')
      const assistantMessages = await db
        .select()
        .from(messages)
        .where(eq(messages.conversationId, conversation.id))
      expect(
        assistantMessages.find((message) => message.role === 'assistant')
          ?.content,
      ).toBe(fullText)

      const txs = await db
        .select()
        .from(creditTransactions)
        .where(eq(creditTransactions.userId, mockUserId))
      const usage = txs.filter((tx) => tx.type === 'usage')
      expect(usage).toHaveLength(1)
      expect(txs.filter((tx) => tx.type === 'refund')).toHaveLength(0)
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      expect(user.credits).toBe(100 + (usage[0].amount ?? 0))
    } finally {
      env.GENERATION_TIMEOUT_MS = originalTimeout
    }
  }, 15000)

  it('streams a successful native-tools response with one terminal finish and no error', async () => {
    mockState.streamOverrides.push((opts) => {
      const onFinish = opts.onFinish as
        | ((result: unknown) => Promise<void> | void)
        | undefined
      const onChunk = opts.onChunk as
        | ((event: { chunk: { type: string; text?: string } }) => void)
        | undefined
      const fullText = 'Jawaban 15.'
      async function* fullStream() {
        yield { type: 'start' }
        yield { type: 'start-step' }
        onChunk?.({ chunk: { type: 'text-delta', text: 'Jawaban ' } })
        yield { type: 'text-delta', id: 'text-0', text: 'Jawaban ' }
        onChunk?.({ chunk: { type: 'text-delta', text: '15.' } })
        yield { type: 'text-delta', id: 'text-0', text: '15.' }
        yield { type: 'finish-step', finishReason: 'stop' }
        yield { type: 'finish', finishReason: 'stop' }
        await onFinish?.({
          content: [{ type: 'text', text: fullText }],
          text: fullText,
          usage: { inputTokens: 3, outputTokens: 4, totalTokens: 7 },
          finishReason: 'stop',
          reasoningText: undefined,
        })
      }
      return {
        text: Promise.resolve(fullText),
        fullStream: fullStream(),
      }
    })
    const [conversation] = await db
      .insert(conversations)
      .values({
        id: crypto.randomUUID(),
        userId: mockUserId,
        title: 'Native completion test',
      } as never)
      .returning()
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const response = await sendMessageCore({
      data: {
        conversationId: conversation.id,
        modelId: 'gh/gpt-4.1',
        content: 'native completion generation',
        skillId: 'none',
      },
      request,
    })
    const body = await response.text()
    const streamFrames = body
      .split('\n\n')
      .map((frame) => frame.trim())
      .filter((frame) => frame.startsWith('data:'))
      .map(
        (frame) =>
          JSON.parse(frame.replace(/^data: /, '')) as {
            type: string
            finishReason?: string
          },
      )
    expect(streamFrames).toEqual([
      { type: 'text-delta', delta: 'Jawaban ' },
      { type: 'text-delta', delta: '15.' },
      { type: 'generation-finish', finishReason: 'stop' },
    ])

    const gens = await db
      .select()
      .from(generationRuns)
      .where(eq(generationRuns.conversationId, conversation.id))
    expect(gens).toHaveLength(1)
    expect(gens[0]).toMatchObject({
      status: 'completed',
      content: 'Jawaban 15.',
    })
    const assistantMessages = await db
      .select()
      .from(messages)
      .where(eq(messages.conversationId, conversation.id))
    expect(
      assistantMessages.find((message) => message.role === 'assistant')
        ?.content,
    ).toBe('Jawaban 15.')
  }, 15_000)

  it('times out a stalled native-tools single-AI stream after first byte and refunds once', async () => {
    const originalTimeout = env.GENERATION_TIMEOUT_MS
    const infoSpy = vi.spyOn(console, 'info')
    env.GENERATION_TIMEOUT_MS = 150
    try {
      mockState.streamOverrides.push((opts) => {
        const onChunk = opts.onChunk as
          | ((event: { chunk: { type: string } }) => void)
          | undefined
        onChunk?.({ chunk: { type: 'start' } })
        let yieldedStart = false
        const stalledIterable: AsyncIterable<unknown> = {
          [Symbol.asyncIterator]() {
            return {
              next: () => {
                if (yieldedStart) {
                  return Promise.withResolvers<IteratorResult<unknown>>()
                    .promise
                }
                yieldedStart = true
                return Promise.resolve({
                  done: false as const,
                  value: { type: 'start' },
                })
              },
            }
          },
        }
        return {
          text: Promise.resolve(''),
          fullStream: stalledIterable,
        }
      })
      const [conversation] = await db
        .insert(conversations)
        .values({
          id: crypto.randomUUID(),
          userId: mockUserId,
          title: 'Native stall deadline test',
        } as never)
        .returning()
      const { sendMessageCore } = await import('../../src/server/core/chat')
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const response = await sendMessageCore({
        data: {
          conversationId: conversation.id,
          modelId: 'gh/gpt-4.1',
          content: 'stalled native generation',
          skillId: 'none',
        },
        request,
      })
      const body = await response.text()

      expect(body.match(/"type":"generation-error"/g) ?? []).toHaveLength(1)
      expect(body).toContain('"code":"ERR-004"')

      const gens = await db
        .select()
        .from(generationRuns)
        .where(eq(generationRuns.conversationId, conversation.id))
      expect(gens).toHaveLength(1)
      expect(gens[0].status).toBe('failed')
      expect(gens[0].error).toMatchObject({ code: 'ERR-004' })

      const idleLogs = infoSpy.mock.calls
        .map(([entry]) => {
          try {
            return JSON.parse(String(entry)) as Record<string, unknown>
          } catch {
            return null
          }
        })
        .filter((entry) => entry?.event === 'inference.idle_timeout')
      expect(idleLogs).toHaveLength(1)
      expect(idleLogs[0]).toMatchObject({
        generationId: gens[0].id,
        modelId: 'gh/gpt-4.1',
      })

      const txs = await db
        .select()
        .from(creditTransactions)
        .where(eq(creditTransactions.userId, mockUserId))
      const usage = txs.filter((tx) => tx.type === 'usage')
      const refunds = txs.filter((tx) => tx.type === 'refund')
      expect(usage).toHaveLength(1)
      expect(refunds).toHaveLength(1)
      expect(refunds[0].amount).toBe(-(usage[0].amount ?? 0))
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      expect(user.credits).toBe(100)
    } finally {
      infoSpy.mockRestore()
      env.GENERATION_TIMEOUT_MS = originalTimeout
    }
  }, 15000)

  it('times out a stalled single-AI retry at the idle deadline and refunds once', async () => {
    const originalTimeout = env.GENERATION_TIMEOUT_MS
    env.GENERATION_TIMEOUT_MS = 150
    try {
      mockState.streamOverrides.push(() => {
        const stalled = new ReadableStream<Uint8Array>({
          start() {},
          cancel() {
            return Promise.withResolvers<void>().promise
          },
        })
        return {
          text: Promise.resolve(''),
          toUIMessageStreamResponse: (init?: {
            headers?: Record<string, string>
          }) =>
            new Response(stalled, {
              headers: {
                ...(init?.headers ?? {}),
                'Content-Type': 'text/event-stream',
              },
            }),
        }
      })
      const [conversation] = await db
        .insert(conversations)
        .values({
          id: crypto.randomUUID(),
          userId: mockUserId,
          title: 'Retry stall deadline test',
        } as never)
        .returning()
      const [userMessage] = await db
        .insert(messages)
        .values({
          conversationId: conversation.id,
          role: 'user',
          content: 'retry stalled generation',
        })
        .returning()
      const [assistantMessage] = await db
        .insert(messages)
        .values({
          conversationId: conversation.id,
          role: 'assistant',
          content: '',
        })
        .returning()
      const failedGenId = crypto.randomUUID()
      await db.insert(generationRuns).values({
        id: failedGenId,
        messageId: assistantMessage.id,
        requestMessageId: userMessage.id,
        conversationId: conversation.id,
        modelId: 'tokenharbor/mimo-v2.6-flash:free',
        routerModelId: 'tokenharbor/mimo-v2.6-flash:free',
        skillId: 'none',
        status: 'failed',
        error: { message: 'Model gagal merespons.', code: 'ERR-001' },
        startedAt: new Date(),
        completedAt: new Date(),
      })
      const { retryGenerationCore } = await import('../../src/server/core/chat')
      const request = new Request('http://localhost:3000', {
        headers: { 'x-test-user': mockUserId },
      })
      const response = await retryGenerationCore({
        generationId: failedGenId,
        request,
      })
      const body = await response.text()

      expect(body).toContain('"type":"generation-error"')
      expect(body).toContain('"code":"ERR-004"')
      const gens = await db
        .select()
        .from(generationRuns)
        .where(eq(generationRuns.conversationId, conversation.id))
      expect(gens).toHaveLength(2)
      const retried = gens.find((gen) => gen.id !== failedGenId)
      expect(retried?.status).toBe('failed')
      expect(retried?.error).toMatchObject({ code: 'ERR-004' })
      const txs = await db
        .select()
        .from(creditTransactions)
        .where(eq(creditTransactions.userId, mockUserId))
      const usage = txs.filter(
        (tx) => tx.type === 'usage' && tx.generationRunId === retried?.id,
      )
      const refunds = txs.filter(
        (tx) => tx.type === 'refund' && tx.generationRunId === retried?.id,
      )
      expect(usage).toHaveLength(1)
      expect(refunds).toHaveLength(1)
      expect(refunds[0].amount).toBe(-(usage[0].amount ?? 0))
      const [user] = await db
        .select()
        .from(users)
        .where(eq(users.id, mockUserId))
      expect(user.credits).toBe(100)
    } finally {
      env.GENERATION_TIMEOUT_MS = originalTimeout
    }
  }, 15000)

  it('getModels returns available models', async () => {
    const { getModelsCore } = await import('../../src/server/core/models')
    const request = new Request('http://localhost:3000', {
      headers: { 'x-test-user': mockUserId },
    })
    const sessionMod = await import('../../src/lib/auth/session')
    vi.mocked(sessionMod.getAuthSession).mockResolvedValueOnce({
      user: { id: mockUserId, email: 'test1@example.com' },
    } as never)
    const models = (await getModelsCore({ request })) as unknown as Array<{
      id: string
    }>
    const selectable = await db
      .select({ id: modelCatalog.id })
      .from(modelCatalog)
      .innerJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
      .where(ne(modelSettings.status, 'retired'))
    expect(models.map((m) => m.id).sort()).toEqual(
      selectable.map((r) => r.id).sort(),
    )
    expect(models.map((m) => m.id)).toContain('auto')
  })
})
