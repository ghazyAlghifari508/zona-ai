/**
 * @vitest-environment node
 */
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
import type * as MessagesCore from '../../src/server/core/messages'
import type * as ResponseRatingCore from '../../src/server/core/response-rating'
import {
  assertIsolatedTestDatabase,
  createFixtureConversation,
  createFixtureGeneration,
  createFixtureUser,
  deleteFixtureUsers,
  type ResponseRatingDatabase,
  requestFor,
  sessionFor,
} from './response-rating-fixtures'

const testDatabaseUrl = process.env.ZONA_P3_TEST_DATABASE_URL ?? ''
const appDatabaseUrl = process.env.DATABASE_URL

describe.skipIf(testDatabaseUrl === '')(
  'persisted response ratings in conversation history',
  () => {
    let database: ResponseRatingDatabase
    let messagesCore: typeof MessagesCore
    let ratingCore: typeof ResponseRatingCore
    let authModule: typeof AuthModule
    const fixtureUserIds: string[] = []

    beforeAll(async () => {
      assertIsolatedTestDatabase(testDatabaseUrl, appDatabaseUrl)
      process.env.DATABASE_URL = testDatabaseUrl
      database = (await import('../../src/lib/db/index')).db
      messagesCore = await import('../../src/server/core/messages')
      ratingCore = await import('../../src/server/core/response-rating')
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

    async function signedInOwner() {
      const userId = await createFixtureUser(database)
      fixtureUserIds.push(userId)
      vi.spyOn(authModule.auth.api, 'getSession').mockResolvedValue(
        sessionFor(userId),
      )
      const conversationId = await createFixtureConversation(database, userId)
      return { userId, conversationId }
    }

    async function loadRuns(conversationId: string) {
      const history = await messagesCore.getMessagesCore({
        data: { conversationId },
        request: requestFor(),
      })
      return history.flatMap((message) => message.generationRuns)
    }

    it('returns the owner rating on the response it belongs to', async () => {
      const { conversationId } = await signedInOwner()
      const likedRun = await createFixtureGeneration(database, {
        conversationId,
        status: 'completed',
        content: 'Jawaban yang disukai',
      })
      const neutralRun = await createFixtureGeneration(database, {
        conversationId,
        status: 'completed',
        content: 'Jawaban yang belum dinilai',
      })
      await ratingCore.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: likedRun, rating: 'like' },
      })

      const runs = await loadRuns(conversationId)

      expect(runs.find((run) => run.id === likedRun)).toMatchObject({
        rating: 'like',
        ratingReason: null,
      })
      expect(runs.find((run) => run.id === neutralRun)).toMatchObject({
        rating: null,
        ratingReason: null,
      })
    })

    it('keeps the persisted dislike reason and forgets it once the rating is cancelled', async () => {
      const { conversationId } = await signedInOwner()
      const runId = await createFixtureGeneration(database, {
        conversationId,
        status: 'completed',
        content: 'Jawaban yang tidak relevan',
      })
      await ratingCore.setResponseRatingCore({
        request: requestFor(),
        data: {
          generationRunId: runId,
          rating: 'dislike',
          reason: 'irrelevant',
        },
      })
      expect(
        (await loadRuns(conversationId)).find((run) => run.id === runId),
      ).toMatchObject({ rating: 'dislike', ratingReason: 'irrelevant' })

      await ratingCore.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: runId, rating: null },
      })

      expect(
        (await loadRuns(conversationId)).find((run) => run.id === runId),
      ).toMatchObject({ rating: null, ratingReason: null })
    })

    it('keeps two responses from the same model apart in history', async () => {
      const { conversationId } = await signedInOwner()
      const firstRun = await createFixtureGeneration(database, {
        conversationId,
        status: 'completed',
        content: 'Jawaban pertama',
        modelId: 'model-a',
      })
      const secondRun = await createFixtureGeneration(database, {
        conversationId,
        status: 'completed',
        content: 'Jawaban kedua',
        modelId: 'model-a',
      })
      await ratingCore.setResponseRatingCore({
        request: requestFor(),
        data: { generationRunId: firstRun, rating: 'like' },
      })
      await ratingCore.setResponseRatingCore({
        request: requestFor(),
        data: {
          generationRunId: secondRun,
          rating: 'dislike',
          reason: 'unclear',
        },
      })

      const runs = await loadRuns(conversationId)

      expect(runs.find((run) => run.id === firstRun)).toMatchObject({
        rating: 'like',
      })
      expect(runs.find((run) => run.id === secondRun)).toMatchObject({
        rating: 'dislike',
        ratingReason: 'unclear',
      })
    })
  },
)
