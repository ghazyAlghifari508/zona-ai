/**
 * @vitest-environment node
 */

import { and, count, eq, inArray } from 'drizzle-orm'
import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import { db } from '../../src/lib/db/index'
import {
  adminEntitlementGrants,
  conversations,
  creditTransactions,
  generationRuns,
  messages,
  modelCatalog,
  modelSettings,
  trialEntitlements,
  users,
} from '../../src/lib/db/schema'
import { setEntitlementClock } from '../../src/lib/pricing/clock'
import { ConversationLimitError } from '../../src/lib/pricing/conversation-limits'
import {
  getPlanById,
  TRIAL_CREDITS,
  TRIAL_PLAN_ID,
} from '../../src/lib/pricing/plans'
import {
  generateArtifactsCore,
  generateCompareArtifactsCore,
} from '../../src/server/core/artifact-generation'
import {
  retryGenerationCore,
  sendCompareMessageCore,
  sendMessageCore,
} from '../../src/server/core/chat'
import { countConversationUserMessages } from '../../src/server/core/conversation-limits'
import { getMessagesCore } from '../../src/server/core/messages'

const mockState = vi.hoisted(() => ({
  streamCalls: 0,
}))

vi.mock('ai', async () => {
  const actual = await vi.importActual<typeof import('ai')>('ai')
  return {
    ...actual,
    streamText: vi.fn((opts: Record<string, unknown>) => {
      const isTitleCall = String(opts.system ?? '').includes('title')
      if (!isTitleCall) mockState.streamCalls += 1
      const onFinish = opts.onFinish as
        | ((o: unknown) => Promise<void>)
        | undefined
      const fakeText = isTitleCall ? 'Judul Uji' : 'Mocked answer'
      const fakeUsage = { inputTokens: 3, outputTokens: 4, totalTokens: 7 }
      if (onFinish) {
        queueMicrotask(() => {
          void onFinish({
            content: [{ type: 'text', text: fakeText }],
            text: fakeText,
            usage: fakeUsage,
            finishReason: 'stop',
            reasoningText: undefined,
          })
        })
      }
      const makeStream = () =>
        new ReadableStream({
          start(controller) {
            controller.enqueue({ type: 'text-delta', text: fakeText })
            controller.enqueue({ type: 'finish', finishReason: 'stop' })
            controller.close()
          },
        })
      return {
        content: Promise.resolve([{ type: 'text', text: fakeText }]),
        finishReason: Promise.resolve('stop'),
        text: Promise.resolve(fakeText),
        fullStream: makeStream(),
        stream: makeStream(),
        toUIMessageStreamResponse: (init?: {
          headers?: Record<string, string>
        }) => new Response(fakeText, { headers: init?.headers }),
        toTextStreamResponse: () => new Response(fakeText),
      }
    }),
  }
})

const USER_ID = 'test-user-conv-limits'
const ADMIN_ID = 'test-admin-conv-limits'

vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: vi.fn(async () => ({
    user: { id: USER_ID, email: `${USER_ID}@example.com`, role: 'user' },
  })),
}))

vi.mock('../../src/lib/security/rate-limit', () => ({
  enforceRateLimit: vi.fn(),
}))

const req = () => new Request('http://localhost:3000/api/chat')

let standardModels: Array<{ id: string; credit: number }> = []

async function cleanupFixtures() {
  await db.delete(conversations).where(eq(conversations.userId, USER_ID))
  await db
    .delete(creditTransactions)
    .where(eq(creditTransactions.userId, USER_ID))
  await db
    .delete(adminEntitlementGrants)
    .where(eq(adminEntitlementGrants.userId, USER_ID))
  await db
    .delete(trialEntitlements)
    .where(eq(trialEntitlements.userId, USER_ID))
  await db.delete(users).where(inArray(users.id, [USER_ID, ADMIN_ID]))
}

async function seedUser(
  planId: 'free' | 'pro' | 'ultra' = 'free',
  credits = 5000,
) {
  await db.insert(users).values({
    id: USER_ID,
    email: `${USER_ID}@example.com`,
    name: 'Limit Tester',
    credits,
    planId,
    role: 'user',
  })
}

async function seedConversationWithMessages(
  userCount: number,
  extra?: { assistantCount?: number; systemCount?: number },
): Promise<string> {
  const [conv] = await db
    .insert(conversations)
    .values({ userId: USER_ID, title: 'Fixture conversation', mode: 'normal' })
    .returning()
  const rows: Array<typeof messages.$inferInsert> = []
  for (let i = 0; i < userCount; i++) {
    rows.push({
      conversationId: conv.id,
      role: 'user',
      content: `Prompt ${i + 1}`,
    })
  }
  for (let i = 0; i < (extra?.assistantCount ?? 0); i++) {
    rows.push({
      conversationId: conv.id,
      role: 'assistant',
      content: `Answer ${i + 1}`,
    })
  }
  for (let i = 0; i < (extra?.systemCount ?? 0); i++) {
    rows.push({
      conversationId: conv.id,
      role: 'system',
      content: `System ${i + 1}`,
    })
  }
  if (rows.length > 0) await db.insert(messages).values(rows)
  return conv.id
}

async function readCredits(): Promise<number> {
  const [row] = await db
    .select({ credits: users.credits })
    .from(users)
    .where(eq(users.id, USER_ID))
  return row?.credits ?? 0
}

async function waitForSettlement() {
  await new Promise((resolve) => setTimeout(resolve, 60))
}

describe('conversation message limit enforcement', () => {
  beforeEach(async () => {
    setEntitlementClock(() => new Date('2026-06-15T12:00:00.000Z'))
    mockState.streamCalls = 0
    await cleanupFixtures()
    if (standardModels.length === 0) {
      const rows = await db
        .select({
          id: modelCatalog.id,
          credit: modelCatalog.creditCostMax,
          creditTier: modelCatalog.creditTier,
          status: modelSettings.status,
          isVirtual: modelCatalog.isVirtual,
        })
        .from(modelCatalog)
        .leftJoin(modelSettings, eq(modelSettings.modelId, modelCatalog.id))
      standardModels = rows
        .filter(
          (r) =>
            !r.isVirtual &&
            r.creditTier !== 'premium' &&
            (r.status === null || r.status === 'active'),
        )
        .slice(0, 4)
        .map((r) => ({ id: r.id, credit: r.credit }))
    }
    expect(standardModels.length).toBeGreaterThanOrEqual(4)
  })

  afterEach(async () => {
    setEntitlementClock(() => new Date())
    await waitForSettlement()
  })

  afterAll(async () => {
    await cleanupFixtures()
  })

  it('allows Free user below 30 ignoring assistant and system messages, then blocks at 30 without inference or credit charge', async () => {
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(29, {
      assistantCount: 30,
      systemCount: 5,
    })
    const model = standardModels[0]

    const res = await sendMessageCore({
      data: {
        conversationId: convId,
        modelId: model.id,
        skillId: 'none',
        content: 'Message 30',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(res).toBeInstanceOf(Response)
    expect(await countConversationUserMessages(convId)).toBe(30)
    const creditsAfter30 = await readCredits()
    expect(creditsAfter30).toBe(500 - model.credit)
    const callsAfter30 = mockState.streamCalls
    expect(callsAfter30).toBe(1)

    await expect(
      sendMessageCore({
        data: {
          conversationId: convId,
          modelId: model.id,
          skillId: 'none',
          content: 'Message 31 should fail',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({
      name: 'ConversationLimitError',
      code: 'ERR-023',
      status: 403,
      retryable: false,
      limit: getPlanById('free').maxMessagesPerConversation,
      canUpgrade: true,
    })

    expect(await countConversationUserMessages(convId)).toBe(30)
    expect(await readCredits()).toBe(creditsAfter30)
    expect(mockState.streamCalls).toBe(callsAfter30)
  })

  it('enforces Pro (100) and Ultra (200) limits', async () => {
    const model = standardModels[0]
    await seedUser('pro', 500)
    const proConvId = await seedConversationWithMessages(30)
    await sendMessageCore({
      data: {
        conversationId: proConvId,
        modelId: model.id,
        skillId: 'none',
        content: 'Pro message 31',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(await countConversationUserMessages(proConvId)).toBe(31)

    const proFullConvId = await seedConversationWithMessages(100)
    await expect(
      sendMessageCore({
        data: {
          conversationId: proFullConvId,
          modelId: model.id,
          skillId: 'none',
          content: 'Pro message 101',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toBeInstanceOf(ConversationLimitError)

    await db.update(users).set({ planId: 'ultra' }).where(eq(users.id, USER_ID))
    await sendMessageCore({
      data: {
        conversationId: proFullConvId,
        modelId: model.id,
        skillId: 'none',
        content: 'Ultra message 101',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(await countConversationUserMessages(proFullConvId)).toBe(101)

    const ultraFullConvId = await seedConversationWithMessages(200)
    await expect(
      sendMessageCore({
        data: {
          conversationId: ultraFullConvId,
          modelId: model.id,
          skillId: 'none',
          content: 'Ultra message 201',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({
      code: 'ERR-023',
      limit: 200,
      canUpgrade: false,
    })
  })

  it('counts a 4-model Compare Mode prompt as exactly one user message', async () => {
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(29)
    const ids = standardModels.slice(0, 4).map((m) => m.id)

    const res = await sendCompareMessageCore({
      data: {
        conversationId: convId,
        modelIds: ids,
        skillId: 'none',
        content: 'Compare 4 models once',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(res).toBeInstanceOf(Response)
    expect(await countConversationUserMessages(convId)).toBe(30)

    const [assistantCount] = await db
      .select({ value: count() })
      .from(messages)
      .where(
        and(
          eq(messages.conversationId, convId),
          eq(messages.role, 'assistant'),
        ),
      )
    expect(Number(assistantCount?.value ?? 0)).toBe(4)

    const creditsBeforeReject = await readCredits()
    await expect(
      sendCompareMessageCore({
        data: {
          conversationId: convId,
          modelIds: ids,
          skillId: 'none',
          content: 'Should be rejected',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023', status: 403 })
    expect(await countConversationUserMessages(convId)).toBe(30)
    expect(await readCredits()).toBe(creditsBeforeReject)
  })

  it('allows retrying a failed generation at the limit without incrementing user message count', async () => {
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(30)
    const model = standardModels[0]
    const [lastUserMsg] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(
        and(eq(messages.conversationId, convId), eq(messages.role, 'user')),
      )
      .limit(1)
    const [failedAssistantMsg] = await db
      .insert(messages)
      .values({ conversationId: convId, role: 'assistant', content: '' })
      .returning()
    const [failedGen] = await db
      .insert(generationRuns)
      .values({
        messageId: failedAssistantMsg.id,
        requestMessageId: lastUserMsg.id,
        conversationId: convId,
        modelId: model.id,
        routerModelId: model.id,
        skillId: 'none',
        status: 'failed',
      })
      .returning()

    const res = await retryGenerationCore({
      generationId: failedGen.id,
      request: req(),
    })
    expect(res).toBeInstanceOf(Response)
    expect(await countConversationUserMessages(convId)).toBe(30)
  })

  it('serializes concurrent submissions near the limit without bypassing 30', async () => {
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(29)
    const model = standardModels[0]

    const results = await Promise.allSettled(
      Array.from({ length: 5 }, (_, index) =>
        sendMessageCore({
          data: {
            conversationId: convId,
            modelId: model.id,
            skillId: 'none',
            content: `Concurrent ${index + 1}`,
            enableWebSearch: false,
          },
          request: req(),
        }),
      ),
    )

    const fulfilled = results.filter((r) => r.status === 'fulfilled')
    const rejected = results.filter((r) => r.status === 'rejected')
    expect(fulfilled).toHaveLength(1)
    expect(rejected).toHaveLength(4)
    for (const item of rejected) {
      expect(item.reason).toMatchObject({ code: 'ERR-023', status: 403 })
    }
    expect(await countConversationUserMessages(convId)).toBe(30)
    expect(await readCredits()).toBe(500 - model.credit)
  })

  it('grants Pro limit during active trial, makes over-limit history read-only after expiry, and preserves admin Pro', async () => {
    const model = standardModels[0]
    await seedUser('free', 500)
    await db.insert(trialEntitlements).values({
      userId: USER_ID,
      planId: TRIAL_PLAN_ID,
      startedAt: new Date('2026-06-10T00:00:00.000Z'),
      expiresAt: new Date('2026-06-17T00:00:00.000Z'),
      creditsGranted: TRIAL_CREDITS,
    })

    const convId = await seedConversationWithMessages(45)
    await sendMessageCore({
      data: {
        conversationId: convId,
        modelId: model.id,
        skillId: 'none',
        content: 'Allowed during active trial',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(await countConversationUserMessages(convId)).toBe(46)

    setEntitlementClock(() => new Date('2026-06-17T00:00:00.000Z'))
    const history = await getMessagesCore({
      data: { conversationId: convId },
      request: req(),
    })
    expect(history.filter((m) => m.role === 'user')).toHaveLength(46)

    const creditsBeforeExpiredReject = await readCredits()
    await expect(
      sendMessageCore({
        data: {
          conversationId: convId,
          modelId: model.id,
          skillId: 'none',
          content: 'Blocked after trial expired',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023', status: 403, limit: 30 })
    expect(await countConversationUserMessages(convId)).toBe(46)
    expect(await readCredits()).toBe(creditsBeforeExpiredReject)

    await db.insert(users).values({
      id: ADMIN_ID,
      email: `${ADMIN_ID}@example.com`,
      name: 'Admin',
      credits: 100,
      planId: 'free',
      role: 'admin',
    })
    await db.insert(adminEntitlementGrants).values({
      userId: USER_ID,
      planId: 'pro',
      grantedByUserId: ADMIN_ID,
      grantedByEmail: `${ADMIN_ID}@example.com`,
    })
    await sendMessageCore({
      data: {
        conversationId: convId,
        modelId: model.id,
        skillId: 'none',
        content: 'Allowed under admin Pro despite expired trial',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(await countConversationUserMessages(convId)).toBe(47)
  })

  it('re-enables a limited conversation on upgrade and enforces lower limit on downgrade without deleting history', async () => {
    const model = standardModels[0]
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(30)

    await expect(
      sendMessageCore({
        data: {
          conversationId: convId,
          modelId: model.id,
          skillId: 'none',
          content: 'Blocked on Free',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023' })

    await db.update(users).set({ planId: 'pro' }).where(eq(users.id, USER_ID))
    await sendMessageCore({
      data: {
        conversationId: convId,
        modelId: model.id,
        skillId: 'none',
        content: 'Allowed after Pro upgrade',
        enableWebSearch: false,
      },
      request: req(),
    })
    expect(await countConversationUserMessages(convId)).toBe(31)

    await db.update(users).set({ planId: 'free' }).where(eq(users.id, USER_ID))
    await expect(
      sendMessageCore({
        data: {
          conversationId: convId,
          modelId: model.id,
          skillId: 'none',
          content: 'Blocked after downgrade',
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023', limit: 30 })
    expect(await countConversationUserMessages(convId)).toBe(31)
  })

  it('enforces conversation limits on artifact generation entry points without charging credits', async () => {
    const model = standardModels[0]
    await seedUser('free', 500)
    const convId = await seedConversationWithMessages(30)

    await expect(
      generateArtifactsCore({
        data: {
          conversationId: convId,
          modelId: model.id,
          content: 'Create PRD at limit',
          operation: { type: 'create', skillId: 'prd-plan' },
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023', status: 403 })
    await expect(
      generateCompareArtifactsCore({
        data: {
          conversationId: convId,
          modelIds: standardModels.slice(0, 2).map((m) => m.id),
          content: 'Create compare checklist at limit',
          operation: { type: 'create', skillId: 'checklist' },
          enableWebSearch: false,
        },
        request: req(),
      }),
    ).rejects.toMatchObject({ code: 'ERR-023', status: 403 })
    expect(await countConversationUserMessages(convId)).toBe(30)
    expect(await readCredits()).toBe(500)
  })
})
