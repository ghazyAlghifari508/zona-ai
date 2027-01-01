/** @vitest-environment node */
import { eq } from 'drizzle-orm'
import postgres from 'postgres'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import {
  type ArtifactStreamEvent,
  createArtifactSseParser,
} from '../../src/lib/ai/artifact-stream'
import { db } from '../../src/lib/db'
import { conversations, users } from '../../src/lib/db/schema'
import { designCanvasDocumentSchema } from '../../src/lib/design/contracts'
import type { ArtifactOperation } from '../../src/lib/utils/validation'
import { generateArtifactsCore } from '../../src/server/core/artifact-generation'
import { getOwnedArtifact } from '../../src/server/core/artifact-repository'
import { readArtifactVersionContentCore } from '../../src/server/core/artifact-workspace'
import { migrateIsolatedSchema } from './isolated-schema'

const { rootUrl, schemaName, store, modelId } = vi.hoisted(() => {
  const rootUrl = process.env.DATABASE_URL ?? ''
  const schemaName = 'zona_p5_real_design_smoke'
  const modelId = process.env.P5_REAL_MODEL
  if (modelId) {
    const scoped = new URL(rootUrl)
    scoped.searchParams.set('options', `-csearch_path=${schemaName},public`)
    process.env.DATABASE_URL = scoped.toString()
  }
  return { rootUrl, schemaName, modelId, store: new Map<string, Uint8Array>() }
})
vi.mock('../../src/lib/auth/session', () => ({
  getAuthSession: async () => ({
    user: {
      id: 'p5-real-smoke',
      email: 'p5-real-smoke@example.test',
      banned: false,
    },
  }),
}))
vi.mock('../../src/lib/r2/client', () => ({
  putObject: async (input: { key: string; body: Uint8Array }) => {
    store.set(input.key, Uint8Array.from(input.body))
  },
  getObject: async (input: { key: string }) => {
    const body = store.get(input.key)
    if (!body) throw new Error('Missing test object')
    return { body, contentType: 'application/vnd.zonallm.design+json' }
  },
  deleteObject: async (input: { key: string }) => {
    store.delete(input.key)
  },
}))

describe.skipIf(!modelId)(
  'real provider Phase 05 bounded smoke (isolated database and in-memory object storage)',
  () => {
    let conversationId: string
    const userId = 'p5-real-smoke'
    beforeAll(async () => {
      const root = postgres(rootUrl, { max: 1 })
      try {
        await root.unsafe(`CREATE SCHEMA ${schemaName}`)
        await root.unsafe(`SET search_path TO ${schemaName}, public`)
        await migrateIsolatedSchema(root, schemaName)
        await root`insert into model_catalog select * from public.model_catalog where id = ${modelId ?? ''} on conflict (id) do nothing`
        await root`insert into model_settings (model_id,is_active,status) select model_id,is_active,status from public.model_settings where model_id = ${modelId ?? ''} on conflict (model_id) do update set is_active=excluded.is_active,status=excluded.status`
      } finally {
        await root.end()
      }
      await db
        .insert(users)
        .values({
          id: userId,
          email: 'p5-real-smoke@example.test',
          name: 'P5 smoke',
          credits: 100,
          planId: 'pro',
        })
      const [conversation] = await db
        .insert(conversations)
        .values({ userId, title: 'Coffee design smoke', mode: 'normal' })
        .returning()
      conversationId = conversation.id
    }, 60_000)
    afterAll(async () => {
      const root = postgres(rootUrl, { max: 1 })
      try {
        await root.unsafe(`DROP SCHEMA IF EXISTS ${schemaName} CASCADE`)
      } finally {
        await root.end()
      }
    })
    async function send(content: string, operation: ArtifactOperation) {
      const response = await generateArtifactsCore({
        data: {
          conversationId,
          modelId: modelId ?? '',
          content,
          operation,
          enableWebSearch: false,
        },
        request: new Request('http://localhost/', {
          signal: AbortSignal.timeout(120_000),
        }),
      })
      const events: ArtifactStreamEvent[] = []
      const parser = createArtifactSseParser({
        onEvent: (event) => events.push(event),
        onError: (error) => {
          throw error
        },
      })
      parser.push(await response.text())
      parser.flush()
      const terminal = events.findLast(
        (event) => event.type === 'artifact-done',
      )
      const created = events.find((event) => event.type === 'artifact-created')
      expect(terminal).toMatchObject({ status: 'completed' })
      if (!created || created.type !== 'artifact-created')
        throw new Error('No persisted artifact event')
      const { bytes } = await readArtifactVersionContentCore({
        userId,
        artifactId: created.artifactId,
        versionId: created.versionId,
      })
      const document = designCanvasDocumentSchema.parse(
        JSON.parse(new TextDecoder().decode(bytes)),
      )
      return { created, document }
    }
    it('generates three frames, revises one, revises all, adds one, and rejects invalid scope', async () => {
      const initial = await send(
        'Create exactly 3 concise static mobile coffee shop pages with IDs home, menu, checkout (one h1, paragraph and simple inline CSS each). Keep each under 700 bytes.',
        { type: 'create', skillId: 'design-canvas', context: [] },
      )
      expect(initial.document.frames.map((frame) => frame.id).sort()).toEqual([
        'checkout',
        'home',
        'menu',
      ])
      const revise = (versionId: string) => ({
        type: 'revise' as const,
        targets: [
          {
            artifactId: initial.created.artifactId,
            versionId,
            mode: 'revise' as const,
            frameId: 'menu',
          },
        ],
        context: [],
      })
      const single = await send(
        'Change the background of this selected page to a dark blue.',
        revise(initial.created.versionId),
      )
      expect(single.created.version).toBe(2)
      expect(
        single.document.frames.filter((frame) => frame.id !== 'menu'),
      ).toEqual(initial.document.frames.filter((frame) => frame.id !== 'menu'))
      expect(
        single.document.frames.find((frame) => frame.id === 'menu')?.html,
      ).not.toEqual(
        initial.document.frames.find((frame) => frame.id === 'menu')?.html,
      )
      const multi = await send(
        'Change the background of all pages to pale green. Preserve each existing page.',
        revise(single.created.versionId),
      )
      expect(multi.created.version).toBe(3)
      expect(multi.document.frames.map((frame) => frame.id)).toEqual(
        initial.document.frames.map((frame) => frame.id),
      )
      for (const frame of multi.document.frames)
        expect(frame.html).not.toEqual(
          single.document.frames.find((previous) => previous.id === frame.id)
            ?.html,
        )
      expect(multi.document.frames.map((frame) => frame.position)).toEqual(
        initial.document.frames.map((frame) => frame.position),
      )
      const added = await send(
        'Add a page called Profile with ID profile and the same visual style. Keep all existing pages.',
        revise(multi.created.versionId),
      )
      expect(added.created.version).toBe(4)
      expect(added.document.frames.slice(0, 3)).toEqual(multi.document.frames)
      expect(added.document.frames).toHaveLength(4)
      const addedFrame = added.document.frames[3]
      expect(addedFrame.position.x).toBeGreaterThan(
        Math.max(
          ...multi.document.frames.map(
            (frame) => frame.position.x + frame.width,
          ),
        ),
      )
      const target = revise(added.created.versionId)
      await expect(
        generateArtifactsCore({
          data: {
            conversationId,
            modelId: modelId ?? '',
            content: 'Change the selected page',
            operation: {
              ...target,
              targets: [{ ...target.targets[0], frameId: 'missing' }],
            },
            enableWebSearch: false,
          },
          request: new Request('http://localhost/'),
        }),
      ).rejects.toMatchObject({ status: 400 })
      const detail = await getOwnedArtifact({
        userId,
        artifactId: initial.created.artifactId,
      })
      expect(detail.currentVersionId).toBe(added.created.versionId)
      expect(detail.versions).toHaveLength(4)

      const clarifyRes = await generateArtifactsCore({
        data: {
          conversationId,
          modelId: modelId ?? '',
          content: 'Change the background color to warm slate.',
          operation: {
            type: 'revise',
            targets: [
              {
                artifactId: initial.created.artifactId,
                versionId: added.created.versionId,
                mode: 'revise',
              },
            ],
            context: [],
          },
          enableWebSearch: false,
        },
        request: new Request('http://localhost/', {
          signal: AbortSignal.timeout(120_000),
        }),
      })
      expect(clarifyRes.headers.get('X-Clarification')).toBe('1')
      const clarifyEvents: ArtifactStreamEvent[] = []
      const clarifyParser = createArtifactSseParser({
        onEvent: (event) => clarifyEvents.push(event),
        onError: (error) => {
          throw error
        },
      })
      clarifyParser.push(await clarifyRes.text())
      clarifyParser.flush()
      expect(clarifyEvents.at(-1)).toMatchObject({
        type: 'artifact-done',
        status: 'completed',
        clarification: true,
      })
      expect(clarifyEvents.some((e) => e.type === 'artifact-created')).toBe(
        false,
      )
      expect(
        clarifyEvents.some(
          (e) =>
            e.type === 'artifact-assistant-text-delta' &&
            e.clarification === true,
        ),
      ).toBe(true)

      const afterClarify = await getOwnedArtifact({
        userId,
        artifactId: initial.created.artifactId,
      })
      expect(afterClarify.currentVersionId).toBe(added.created.versionId)
      expect(afterClarify.versions).toHaveLength(4)

      const [account] = await db
        .select({ credits: users.credits })
        .from(users)
        .where(eq(users.id, userId))
      expect(account.credits).toBeLessThan(100)
    }, 480_000)
  },
)
