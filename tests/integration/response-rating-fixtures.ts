import { randomUUID } from 'node:crypto'
import { eq } from 'drizzle-orm'
import type { db as appDatabase } from '../../src/lib/db/index'
import {
  conversations,
  generationRuns,
  messages,
  users,
} from '../../src/lib/db/schema'

export type ResponseRatingDatabase = typeof appDatabase

const APPLICATION_DATABASE_NAME = 'zona_ai'

export function assertIsolatedTestDatabase(testDatabaseUrl: string) {
  const databaseName = new URL(testDatabaseUrl).pathname.replace(/^\//, '')
  if (databaseName === APPLICATION_DATABASE_NAME) {
    throw new Error(
      `ZONA_P3_TEST_DATABASE_URL must not point at the application database "${APPLICATION_DATABASE_NAME}"`,
    )
  }
}

export async function createFixtureUser(database: ResponseRatingDatabase) {
  const id = `rr-${randomUUID()}`
  await database.insert(users).values({ id, email: `${id}@example.test` })
  return id
}

export async function createFixtureConversation(
  database: ResponseRatingDatabase,
  userId: string,
) {
  const [conversation] = await database
    .insert(conversations)
    .values({ userId })
    .returning({ id: conversations.id })
  if (!conversation) throw new Error('Fixture conversation was not created')
  return conversation.id
}

export async function createFixtureGeneration(
  database: ResponseRatingDatabase,
  input: {
    conversationId: string
    status: string
    content: string | null
    skillId?: string | null
    modelId?: string
  },
) {
  const [message] = await database
    .insert(messages)
    .values({
      conversationId: input.conversationId,
      role: 'assistant',
      content: input.content ?? '',
    })
    .returning({ id: messages.id })
  if (!message) throw new Error('Fixture message was not created')

  const [run] = await database
    .insert(generationRuns)
    .values({
      messageId: message.id,
      conversationId: input.conversationId,
      modelId: input.modelId ?? 'fixture-model',
      routerModelId: 'fixture/router',
      skillId: input.skillId ?? null,
      status: input.status,
      content: input.content,
    })
    .returning({ id: generationRuns.id })
  if (!run) throw new Error('Fixture generation run was not created')
  return run.id
}

export async function deleteFixtureUsers(
  database: ResponseRatingDatabase,
  userIds: readonly string[],
) {
  for (const userId of userIds) {
    await database.delete(users).where(eq(users.id, userId))
  }
}

export function sessionFor(userId: string) {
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

export function requestFor() {
  return new Request('http://localhost/api/response-ratings')
}
