/**
 * @vitest-environment node
 */
import { eq } from 'drizzle-orm'
import {
  afterAll,
  afterEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest'
import type * as AuthModule from '../../src/lib/auth/auth'
import {
  generationFeedback,
  generationRuns,
  users,
} from '../../src/lib/db/schema'
import type * as ResponseRatingCore from '../../src/server/core/response-rating'
import type * as ResponseRatingFunctions from '../../src/server/functions/response-rating'
import {
  assertIsolatedTestDatabase,
  createFixtureConversation,
  createFixtureGeneration,
  createFixtureUser,
  deleteFixtureUsers,
  type ResponseRatingDatabase,
} from './response-rating-fixtures'

const testDatabaseUrl = process.env.ZONA_P3_TEST_DATABASE_URL ?? ''
const appDatabaseUrl = process.env.DATABASE_URL

function sessionFor(userId: string) {
  return {
    session: {
      id: `sess-${userId}`,
      createdAt: new Date(),
      updatedAt: new Date(),
      userId,
      expiresAt: new Date(Date.now() + 86_400_000),
      token: `tok-${userId}`,
    },
    user: {
      id: userId,
      email: `${userId}@example.test`,
      name: 'Pengguna Uji',
      emailVerified: true,
      createdAt: new Date(),
      updatedAt: new Date(),
      role: 'user',
      banned: false,
    },
  }
}

function requestFor() {
  return new Request('http://localhost/api/response-ratings')
}

describe.skipIf(testDatabaseUrl === '')(
  'response rating mutation on an isolated database',
  () => {
    let database: ResponseRatingDatabase
    let core: typeof ResponseRatingCore
    let functions: typeof ResponseRatingFunctions
    let authModule: typeof AuthModule
    const fixtureUserIds: string[] = []

    beforeAll(async () => {
      assertIsolatedTestDatabase(testDatabaseUrl, appDatabaseUrl)
      process.env.DATABASE_URL = testDatabaseUrl
      database = (await import('../../src/lib/db/index')).db
      core = await import('../../src/server/core/response-rating')
      functions = await import('../../src/server/functions/response-rating')
      authModule = await import('../../src/lib/auth/auth')
    })

    afterEach(() => {
      vi.restoreAllMocks()
    })

    afterAll(async () => {
      await deleteFixtureUsers(database, fixtureUserIds)
      if (appDatabaseUrl === undefined) {
        Reflect.deleteProperty(process.env, 'DATABASE_URL')
      } else {
        process.env.DATABASE_URL = appDatabaseUrl
      }
    })

    async function trackUser() {
      const userId = await createFixtureUser(database)
      fixtureUserIds.push(userId)
      return userId
    }

    async function createOwnedResponse(
      input: {
        status?: string
        content?: string | null
        skillId?: string | null
      } = {},
    ) {
      const userId = await trackUser()
      const conversationId = await createFixtureConversation(database, userId)
      const generationRunId = await createFixtureGeneration(database, {
        conversationId,
        status: input.status ?? 'completed',
        content:
          input.content === undefined
            ? 'Jawaban fixture yang valid'
            : input.content,
        skillId: input.skillId ?? null,
      })
      return { userId, conversationId, generationRunId }
    }

    function signInAs(userId: string) {
      vi.spyOn(authModule.auth.api, 'getSession').mockResolvedValue(
        sessionFor(userId),
      )
    }

    async function ratingsFor(generationRunId: string) {
      return database
        .select({
          userId: generationFeedback.userId,
          rating: generationFeedback.rating,
          reason: generationFeedback.reason,
        })
        .from(generationFeedback)
        .where(eq(generationFeedback.generationRunId, generationRunId))
    }

    async function responseSnapshot(generationRunId: string, userId: string) {
      const [run] = await database
        .select({
          status: generationRuns.status,
          content: generationRuns.content,
          modelId: generationRuns.modelId,
        })
        .from(generationRuns)
        .where(eq(generationRuns.id, generationRunId))
      const [account] = await database
        .select({ credits: users.credits })
        .from(users)
        .where(eq(users.id, userId))
      return { run, credits: account?.credits }
    }

    it('stores a like for a completed response of its owner', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)

      const result = await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })

      expect(result).toEqual({
        generationRunId: owned.generationRunId,
        rating: 'like',
        reason: null,
      })
      expect(await ratingsFor(owned.generationRunId)).toEqual([
        { userId: owned.userId, rating: 'like', reason: null },
      ])
    })

    it('turns a like into a dislike with a reason on the same row', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)
      await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })

      const result = await core.setResponseRatingCore({
        request: requestFor(),
        data: {
          generationRunId: owned.generationRunId,
          rating: 'dislike',
          reason: 'unclear',
        },
      })

      expect(result).toEqual({
        generationRunId: owned.generationRunId,
        rating: 'dislike',
        reason: 'unclear',
      })
      expect(await ratingsFor(owned.generationRunId)).toEqual([
        { userId: owned.userId, rating: 'dislike', reason: 'unclear' },
      ])
    })

    it('drops the dislike reason when the rating moves back to like', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)
      await core.setResponseRatingCore({
        request: requestFor(),
        data: {
          generationRunId: owned.generationRunId,
          rating: 'dislike',
          reason: 'incomplete',
        },
      })

      await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })

      expect(await ratingsFor(owned.generationRunId)).toEqual([
        { userId: owned.userId, rating: 'like', reason: null },
      ])
    })

    it('removes the stored rating when the owner cancels it', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)
      await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })

      const result = await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: null },
      })

      expect(result).toEqual({
        generationRunId: owned.generationRunId,
        rating: null,
        reason: null,
      })
      expect(await ratingsFor(owned.generationRunId)).toEqual([])
    })

    it('keeps one row when the same rating is sent again', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)

      await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })
      await core.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: owned.generationRunId, rating: 'like' },
      })

      expect(await ratingsFor(owned.generationRunId)).toHaveLength(1)
    })

    it('keeps exactly one row when rapid requests race on the same response', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)

      await Promise.all([
        core.setResponseRatingCore({
          request: requestFor(),
          data: { generationRunId: owned.generationRunId, rating: 'like' },
        }),
        core.setResponseRatingCore({
          request: requestFor(),
          data: {
            generationRunId: owned.generationRunId,
            rating: 'dislike',
            reason: 'other',
          },
        }),
        core.setResponseRatingCore({
          request: requestFor(),
          data: { generationRunId: owned.generationRunId, rating: 'like' },
        }),
      ])

      const rows = await ratingsFor(owned.generationRunId)
      expect(rows).toHaveLength(1)
      expect(['like', 'dislike']).toContain(rows[0]?.rating)
    })

    it('refuses to rate a response that belongs to another user', async () => {
      const owned = await createOwnedResponse()
      const intruderId = await trackUser()
      signInAs(intruderId)

      await expect(
        core.setResponseRatingCore({
          request: requestFor(),
          data: { generationRunId: owned.generationRunId, rating: 'like' },
        }),
      ).rejects.toMatchObject({ status: 403 })
      expect(await ratingsFor(owned.generationRunId)).toEqual([])
    })

    it('refuses a generation run that does not exist', async () => {
      const owner = await trackUser()
      signInAs(owner)

      await expect(
        core.setResponseRatingCore({
          request: requestFor(),
          data: { generationRunId: crypto.randomUUID(), rating: 'like' },
        }),
      ).rejects.toMatchObject({ status: 404 })
    })

    it.each([
      ['still streaming', { status: 'streaming' }],
      ['failed', { status: 'failed', content: 'Gagal di tengah jalan' }],
      ['without visible text', { content: '   ' }],
      ['an empty answer', { content: '' }],
      ['an artifact skill', { skillId: 'checklist' }],
    ] as const)(
      'refuses to rate a response that is %s',
      async (_label, overrides) => {
        const owned = await createOwnedResponse(overrides)
        signInAs(owned.userId)

        await expect(
          core.setResponseRatingCore({
            request: requestFor(),
            data: { generationRunId: owned.generationRunId, rating: 'like' },
          }),
        ).rejects.toMatchObject({ status: 409 })
        expect(await ratingsFor(owned.generationRunId)).toEqual([])
      },
    )

    it('refuses requests without a signed-in session', async () => {
      const owned = await createOwnedResponse()
      vi.spyOn(authModule.auth.api, 'getSession').mockResolvedValue(null)

      await expect(
        core.setResponseRatingCore({
          request: requestFor(),
          data: { generationRunId: owned.generationRunId, rating: 'like' },
        }),
      ).rejects.toMatchObject({ status: 401 })
      expect(await ratingsFor(owned.generationRunId)).toEqual([])
    })

    it('leaves the response status, content, model and credits unchanged', async () => {
      const owned = await createOwnedResponse()
      signInAs(owned.userId)
      const before = await responseSnapshot(owned.generationRunId, owned.userId)

      await core.setResponseRatingCore({
        request: requestFor(),
        data: {
          generationRunId: owned.generationRunId,
          rating: 'dislike',
          reason: 'inaccurate',
        },
      })

      expect(
        await responseSnapshot(owned.generationRunId, owned.userId),
      ).toEqual(before)
    })

    it('exposes the server function that wraps the core mutation', () => {
      expect(typeof functions.setResponseRatingFn).toBe('function')
    })
  },
)
