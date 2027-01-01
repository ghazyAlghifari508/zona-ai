import { z } from 'zod'
import { ARTIFACT_TITLE_MAX_LENGTH } from '../utils/constants'

export const DESIGN_CANVAS_MIME_TYPE =
  'application/vnd.zonallm.design+json' as const

export const DESIGN_PLATFORMS = [
  'desktop',
  'tablet',
  'mobile',
  'responsive',
] as const
export type DesignPlatform = (typeof DESIGN_PLATFORMS)[number]

export const DESIGN_DEVICES = ['desktop', 'tablet', 'mobile'] as const
export type DesignDevice = (typeof DESIGN_DEVICES)[number]

export const DESIGN_MAX_FRAMES = 8
export const DESIGN_MAX_HTML_BYTES_PER_FRAME = 128 * 1024
export const DESIGN_MAX_TOTAL_HTML_BYTES = 512 * 1024
export const DESIGN_MAX_ARTIFACT_BYTES = 640 * 1024
export const DESIGN_MAX_INLINE_DATA_URL_BYTES = 16 * 1024
export const DESIGN_MAX_CONCEPT_LENGTH = 500
export const DESIGN_MAX_FRAME_NAME_LENGTH = 80
export const DESIGN_MAX_FRAME_ID_LENGTH = 64
export const DESIGN_MIN_FRAME_WIDTH = 240
export const DESIGN_MAX_FRAME_WIDTH = 2560
export const DESIGN_MIN_FRAME_HEIGHT = 240
export const DESIGN_MAX_FRAME_HEIGHT = 12_000
export const DESIGN_MAX_POSITION_ABS = 100_000
export const DESIGN_MIN_ZOOM = 0.05
export const DESIGN_MAX_ZOOM = 2

export const designFrameIdSchema = z
  .string()
  .trim()
  .min(1)
  .max(DESIGN_MAX_FRAME_ID_LENGTH)
  .regex(/^[a-z0-9][a-z0-9-]*$/, 'Frame ID must be a lowercase slug')

export const designPointSchema = z.object({
  x: z
    .number()
    .finite()
    .min(-DESIGN_MAX_POSITION_ABS)
    .max(DESIGN_MAX_POSITION_ABS),
  y: z
    .number()
    .finite()
    .min(-DESIGN_MAX_POSITION_ABS)
    .max(DESIGN_MAX_POSITION_ABS),
})
export type DesignPoint = z.infer<typeof designPointSchema>

export const designCanvasViewportSchema = z.object({
  zoom: z.number().finite().min(DESIGN_MIN_ZOOM).max(DESIGN_MAX_ZOOM),
  pan: designPointSchema,
})
export type DesignCanvasViewport = z.infer<typeof designCanvasViewportSchema>

export const designFrameSchema = z.object({
  id: designFrameIdSchema,
  name: z.string().trim().min(1).max(DESIGN_MAX_FRAME_NAME_LENGTH),
  width: z
    .number()
    .int()
    .min(DESIGN_MIN_FRAME_WIDTH)
    .max(DESIGN_MAX_FRAME_WIDTH),
  height: z
    .number()
    .int()
    .min(DESIGN_MIN_FRAME_HEIGHT)
    .max(DESIGN_MAX_FRAME_HEIGHT),
  html: z.string().min(1),
  position: designPointSchema,
  device: z.enum(DESIGN_DEVICES).optional(),
})
export type DesignFrame = z.infer<typeof designFrameSchema>

export const designCanvasDocumentSchema = z
  .object({
    schemaVersion: z.literal(1),
    kind: z.literal('design-canvas'),
    title: z.string().trim().min(1).max(ARTIFACT_TITLE_MAX_LENGTH),
    concept: z.string().trim().min(1).max(DESIGN_MAX_CONCEPT_LENGTH).optional(),
    platform: z.enum(DESIGN_PLATFORMS),
    frames: z.array(designFrameSchema).min(1).max(DESIGN_MAX_FRAMES),
  })
  .superRefine((doc, ctx) => {
    const ids = new Set<string>()
    const names = new Set<string>()
    let totalHtmlBytes = 0
    for (let i = 0; i < doc.frames.length; i++) {
      const frame = doc.frames[i]
      if (ids.has(frame.id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['frames', i, 'id'],
          message: `Duplicate frame id "${frame.id}"`,
        })
      }
      ids.add(frame.id)
      const normalizedName = frame.name.toLowerCase()
      if (names.has(normalizedName)) {
        ctx.addIssue({
          code: 'custom',
          path: ['frames', i, 'name'],
          message: `Duplicate frame name "${frame.name}"`,
        })
      }
      names.add(normalizedName)
      const frameBytes = new TextEncoder().encode(frame.html).byteLength
      if (frameBytes > DESIGN_MAX_HTML_BYTES_PER_FRAME) {
        ctx.addIssue({
          code: 'custom',
          path: ['frames', i, 'html'],
          message: `Frame "${frame.id}" HTML exceeds ${DESIGN_MAX_HTML_BYTES_PER_FRAME} bytes`,
        })
      }
      totalHtmlBytes += frameBytes
    }
    if (totalHtmlBytes > DESIGN_MAX_TOTAL_HTML_BYTES) {
      ctx.addIssue({
        code: 'custom',
        path: ['frames'],
        message: `Total HTML exceeds ${DESIGN_MAX_TOTAL_HTML_BYTES} bytes`,
      })
    }
  })

export type DesignCanvasDocument = z.infer<typeof designCanvasDocumentSchema>

export const designFrameLayoutSchema = z.object({
  position: designPointSchema,
})
export type DesignFrameLayout = z.infer<typeof designFrameLayoutSchema>

export const designCanvasLayoutStateSchema = z.object({
  frames: z.record(z.string(), designFrameLayoutSchema).default({}),
  viewport: designCanvasViewportSchema.optional(),
})
export type DesignCanvasLayoutState = z.infer<
  typeof designCanvasLayoutStateSchema
>

export const designCanvasLayoutPatchSchema = z
  .object({
    frames: z.record(designFrameIdSchema, designFrameLayoutSchema).optional(),
    viewport: designCanvasViewportSchema.optional(),
  })
  .refine(
    (patch) => {
      const frameCount = patch.frames ? Object.keys(patch.frames).length : 0
      return frameCount <= DESIGN_MAX_FRAMES
    },
    { message: 'Too many frame layout entries' },
  )
  .refine(
    (patch) => patch.frames !== undefined || patch.viewport !== undefined,
    { message: 'Layout patch must include frames or viewport' },
  )

export type DesignCanvasLayoutPatch = z.infer<
  typeof designCanvasLayoutPatchSchema
>

export const designMetaSchema = z.object({
  frameCount: z.number().int().min(1).max(DESIGN_MAX_FRAMES),
  platform: z.enum(DESIGN_PLATFORMS),
  frameIds: z.array(designFrameIdSchema).min(1).max(DESIGN_MAX_FRAMES),
})
export type DesignMeta = z.infer<typeof designMetaSchema>

export function buildDesignMeta(doc: DesignCanvasDocument): DesignMeta {
  return {
    frameCount: doc.frames.length,
    platform: doc.platform,
    frameIds: doc.frames.map((frame) => frame.id),
  }
}

export function slugifyDesignFrameId(raw: string): string {
  const slug = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, DESIGN_MAX_FRAME_ID_LENGTH)
  return slug || 'frame'
}

export function sanitizeDesignFileStem(
  raw: string,
  fallback = 'design',
): string {
  const stem = raw
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return stem || fallback
}

export function buildDesignArtifactFileName(title: string): string {
  return `${sanitizeDesignFileStem(title, 'design')}.design.json`
}

export function buildDesignDownloadFileName(
  title: string,
  frameCount: number,
): string {
  const stem = sanitizeDesignFileStem(title, 'design')
  return frameCount === 1 ? `${stem}.html` : `${stem}.zip`
}

export function reconcileDesignLayout(
  frames: readonly DesignFrame[],
  layout: DesignCanvasLayoutState | null | undefined,
): DesignFrame[] {
  if (!layout) return frames.map((frame) => ({ ...frame }))
  return frames.map((frame) => {
    const saved = layout.frames[frame.id]
    if (!saved) return { ...frame }
    return {
      ...frame,
      position: { x: saved.position.x, y: saved.position.y },
    }
  })
}

export function mergeDesignLayoutState(
  current: DesignCanvasLayoutState | null | undefined,
  patch: DesignCanvasLayoutPatch,
  allowedFrameIds?: ReadonlySet<string>,
): DesignCanvasLayoutState {
  const frames: Record<string, DesignFrameLayout> = {}
  if (current?.frames) {
    for (const [id, entry] of Object.entries(current.frames)) {
      if (allowedFrameIds && !allowedFrameIds.has(id)) continue
      frames[id] = {
        position: { x: entry.position.x, y: entry.position.y },
      }
    }
  }
  if (patch.frames) {
    for (const [id, entry] of Object.entries(patch.frames)) {
      if (allowedFrameIds && !allowedFrameIds.has(id)) continue
      frames[id] = {
        position: { x: entry.position.x, y: entry.position.y },
      }
    }
  }
  const viewport = patch.viewport ?? current?.viewport
  return {
    frames,
    ...(viewport
      ? { viewport: { zoom: viewport.zoom, pan: { ...viewport.pan } } }
      : {}),
  }
}

const htmlSchema = z.string().min(1).max(DESIGN_MAX_HTML_BYTES_PER_FRAME)
export const sourceEditsSchema = z
  .array(
    z.strictObject({
      frameId: designFrameIdSchema,
      html: htmlSchema,
    }),
  )
  .min(1)
  .max(DESIGN_MAX_FRAMES)

export const saveDesignSourceSchema = z
  .object({
    artifactId: z.string().uuid(),
    versionId: z.string().uuid(),
    expectedCurrentVersionId: z.string().uuid(),
    edits: sourceEditsSchema.optional(),
  })
  .strict()

export type SaveDesignSourceInput = z.infer<typeof saveDesignSourceSchema>
