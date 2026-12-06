/**
 * @vitest-environment node
 */
import { eq, sql } from 'drizzle-orm'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { conversations, generationFeedback } from '../../src/lib/db/schema'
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

function postgresErrorCode(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined
  if ('code' in error && typeof error.code === 'string') return error.code
  return postgresErrorCode(error.cause)
}

async function errorCodeOf(operation: Promise<unknown>) {
  try {
    await operation
    return undefined
  } catch (error) {
    return postgresErrorCode(error)
  }
}

describe.skipIf(testDatabaseUrl === '')('generation_feedback schema', () => {
  let database: ResponseRatingDatabase
  const fixtureUserIds: string[] = []

  beforeAll(async () => {
    assertIsolatedTestDatabase(testDatabaseUrl, appDatabaseUrl)
    process.env.DATABASE_URL = testDatabaseUrl
    const databaseModule = await import('../../src/lib/db/index')
    database = databaseModule.db
  })

  afterAll(async () => {
    await deleteFixtureUsers(database, fixtureUserIds)
    if (appDatabaseUrl === undefined) {
      Reflect.deleteProperty(process.env, 'DATABASE_URL')
    } else {
      process.env.DATABASE_URL = appDatabaseUrl
    }
  })

  async function createRatableGeneration() {
    const userId = await createFixtureUser(database)
    fixtureUserIds.push(userId)
    const conversationId = await createFixtureConversation(database, userId)
    const generationRunId = await createFixtureGeneration(database, {
      conversationId,
      status: 'completed',
      content: 'Jawaban fixture',
    })
    return { userId, conversationId, generationRunId }
  }

  async function countRatings(generationRunId: string) {
    const rows = await database
      .select({ id: generationFeedback.id })
      .from(generationFeedback)
      .where(eq(generationFeedback.generationRunId, generationRunId))
    return rows.length
  }

  it('stores at most one rating for each user and generation run', async () => {
    const { userId, generationRunId } = await createRatableGeneration()
    await database
      .insert(generationFeedback)
      .values({ userId, generationRunId, rating: 'like' })

    const duplicateCode = await errorCodeOf(
      database
        .insert(generationFeedback)
        .values({ userId, generationRunId, rating: 'dislike' }),
    )

    expect(duplicateCode).toBe('23505')
    expect(await countRatings(generationRunId)).toBe(1)
  })

  it('keeps ratings of different users on the same generation run independent', async () => {
    const { userId, generationRunId } = await createRatableGeneration()
    const otherUserId = await createFixtureUser(database)
    fixtureUserIds.push(otherUserId)
    await database
      .insert(generationFeedback)
      .values({ userId, generationRunId, rating: 'like' })

    await database
      .insert(generationFeedback)
      .values({ userId: otherUserId, generationRunId, rating: 'dislike' })

    expect(await countRatings(generationRunId)).toBe(2)
  })

  it('rejects rating values outside like and dislike', async () => {
    const { userId, generationRunId } = await createRatableGeneration()

    const code = await errorCodeOf(
      database.execute(sql`
        insert into generation_feedback (user_id, generation_run_id, rating)
        values (${userId}, ${generationRunId}, 'love')
      `),
    )

    expect(code).toBe('23514')
  })

  it('accepts a dislike reason from the approved list', async () => {
    const { userId, generationRunId } = await createRatableGeneration()

    await database.insert(generationFeedback).values({
      userId,
      generationRunId,
      rating: 'dislike',
      reason: 'inaccurate',
    })

    expect(await countRatings(generationRunId)).toBe(1)
  })

  it('rejects a dislike reason on a like rating', async () => {
    const { userId, generationRunId } = await createRatableGeneration()

    const code = await errorCodeOf(
      database.insert(generationFeedback).values({
        userId,
        generationRunId,
        rating: 'like',
        reason: 'inaccurate',
      }),
    )

    expect(code).toBe('23514')
  })

  it('removes ratings when their conversation is deleted', async () => {
    const { userId, conversationId, generationRunId } =
      await createRatableGeneration()
    await database
      .insert(generationFeedback)
      .values({ userId, generationRunId, rating: 'like' })

    await database
      .delete(conversations)
      .where(eq(conversations.id, conversationId))

    expect(await countRatings(generationRunId)).toBe(0)
  })

  it('removes ratings when their user is deleted', async () => {
    const { userId, generationRunId } = await createRatableGeneration()
    await database
      .insert(generationFeedback)
      .values({ userId, generationRunId, rating: 'like' })

    await deleteFixtureUsers(database, [userId])

    expect(await countRatings(generationRunId)).toBe(0)
  })
})
