import { z } from 'zod'
import { DESIGN_FRAME_GAP_PX } from './canvas-layout'
import {
  DESIGN_MAX_ARTIFACT_BYTES,
  DESIGN_MAX_FRAMES,
  type DesignCanvasDocument,
  designCanvasDocumentSchema,
  designFrameIdSchema,
  designFrameSchema,
  sourceEditsSchema,
} from './contracts'
import { finalizeFrameDocument } from './frame-document'
import { validateDesignFrameSet } from './html-safety'

export function validateDesignDocument(
  document: DesignCanvasDocument,
): DesignCanvasDocument {
  const parsed = designCanvasDocumentSchema.parse(document)
  const safety = validateDesignFrameSet(parsed.frames)
  if (!safety.ok) throw new Error(safety.error)
  if (
    new TextEncoder().encode(JSON.stringify(parsed)).length >
    DESIGN_MAX_ARTIFACT_BYTES
  ) {
    throw new Error('Design document exceeds size limit.')
  }
  return parsed
}

export function applySourceEdits(
  document: DesignCanvasDocument,
  edits: z.infer<typeof sourceEditsSchema>,
): DesignCanvasDocument {
  const changes = new Map(
    sourceEditsSchema.parse(edits).map((edit) => [edit.frameId, edit.html]),
  )
  if (
    changes.size !== edits.length ||
    [...changes.keys()].some(
      (id) => !document.frames.some((frame) => frame.id === id),
    )
  ) {
    throw new Error('Invalid frame selection.')
  }
  return validateDesignDocument({
    ...document,
    frames: document.frames.map((frame) =>
      changes.has(frame.id)
        ? {
            ...frame,
            html: finalizeFrameDocument(changes.get(frame.id) ?? ''),
          }
        : frame,
    ),
  })
}

export type RevisionScope = {
  action: 'replace' | 'add' | 'delete'
  frameIds: string[]
  allowResize?: boolean
}

export type DesignClarificationReason =
  | 'ambiguous_target'
  | 'negated_mutation'
  | 'mixed_structural'
  | 'multi_frame_add'

export type DesignClarification = {
  kind: 'clarification'
  reason: DesignClarificationReason
  message: string
  frames: Array<{ id: string; name: string }>
}

export type DesignScopeResolution =
  | { kind: 'resolved'; scope: RevisionScope }
  | DesignClarification

export function classifyDesignRevisionScope(
  document: DesignCanvasDocument,
  instruction: string,
  selectedId?: string,
): DesignScopeResolution {
  if (selectedId && !document.frames.some((frame) => frame.id === selectedId))
    throw new Error('Selected frame is no longer available.')
  const frames = document.frames.map((frame) => ({
    id: frame.id,
    name: frame.name,
  }))
  const lower = instruction.toLowerCase()
  const negatedMutation =
    /\b(?:do not|don't|never|jangan|tanpa|without)\s+(?:delete|remove|hapus|hilangkan|add|create|buat|tambah|tambahkan|change|update|ubah|ganti)\b/i.test(
      lower,
    )
  if (negatedMutation) {
    return {
      kind: 'clarification',
      reason: 'negated_mutation',
      message:
        'Specify the requested changes directly, including the frame scope.',
      frames,
    }
  }
  const named = document.frames
    .filter((frame) =>
      [frame.name.toLowerCase(), frame.id].some((name) => {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return new RegExp(
          `(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`,
          'u',
        ).test(lower)
      }),
    )
    .map((frame) => frame.id)
  const all =
    /\b(all (?:pages|frames|screens)|all of them|entire design|every (?:page|frame|screen)|semua (?:halaman|frame|layar)|semuanya|seluruh (?:desain|halaman|frame))\b/i.test(
      lower,
    )
  const multiFrameAdd =
    /\b(?:add|create|tambahkan|buat|tambah)\s+(?:[2-9]|two|three|four|five|dua|tiga|empat|lima|multiple|several|beberapa)\s+(?:new\s+)?(?:pages|frames|screens|halaman|layar)\b/i.test(
      lower,
    )
  const add =
    multiFrameAdd ||
    /\b(?:add|create|tambahkan|buat|tambah)\s+(?:(?:a|an|new|one|satu|baru)\s+)*(?:page|frame|screen|halaman|layar)\b/i.test(
      lower,
    ) ||
    /\b(?:add|create)\s+(?:a |an |new )?[a-z0-9-]+\s+(?:page|frame|screen)\b/i.test(
      lower,
    )
  const remove =
    /\b(?:delete|remove|hapus|hilangkan)\s+(?:(?:the|this|selected|ini|all|semua|seluruh)\s+)*(?:pages?|frames?|screens?|halaman|layar)\b/i.test(
      lower,
    ) ||
    named.some((id) => {
      const frame = document.frames.find((item) => item.id === id)
      return [frame?.name.toLowerCase(), id].some((name) => {
        if (!name) return false
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
        return new RegExp(
          `\\b(?:delete|remove|hapus|hilangkan)\\s+(?:(?:the|this|selected)\\s+)?${escaped}\\s+(?:pages?|frames?|screens?|halaman|layar)\\b`,
          'i',
        ).test(lower)
      })
    })
  if (add && remove) {
    return {
      kind: 'clarification',
      reason: 'mixed_structural',
      message: 'Specify one frame operation per request.',
      frames,
    }
  }
  if (multiFrameAdd) {
    return {
      kind: 'clarification',
      reason: 'multi_frame_add',
      message:
        'Add one page or frame at a time and specify which page to create first.',
      frames,
    }
  }
  if (add) return { kind: 'resolved', scope: { action: 'add', frameIds: [] } }
  const frameIds = all
    ? document.frames.map((frame) => frame.id)
    : named.length
      ? named
      : selectedId
        ? [selectedId]
        : document.frames.length === 1
          ? [document.frames[0].id]
          : []
  if (frameIds.length === 0) {
    return {
      kind: 'clarification',
      reason: 'ambiguous_target',
      message: 'Select a frame or explicitly specify the pages to edit.',
      frames,
    }
  }
  if (remove && (all || frameIds.length === document.frames.length))
    throw new Error('At least one frame must remain.')
  return {
    kind: 'resolved',
    scope: {
      action: remove ? 'delete' : 'replace',
      frameIds,
      ...(!remove &&
      /\b(resize|dimensions?|width|height|resolution|ukuran|dimensi|lebar|tinggi|resolusi)\b/i.test(
        lower,
      )
        ? { allowResize: true }
        : {}),
    },
  }
}

export function resolveDesignRevisionScope(
  document: DesignCanvasDocument,
  instruction: string,
  selectedId?: string,
): RevisionScope {
  const result = classifyDesignRevisionScope(document, instruction, selectedId)
  if (result.kind === 'clarification') throw new Error(result.message)
  return result.scope
}

const revisionSchema = z.strictObject({
  replace: z
    .array(
      sourceEditsSchema.element.extend({
        width: designFrameSchema.shape.width.optional(),
        height: designFrameSchema.shape.height.optional(),
      }),
    )
    .max(DESIGN_MAX_FRAMES)
    .optional()
    .default([]),
  add: z
    .array(designFrameSchema.omit({ position: true }))
    .max(DESIGN_MAX_FRAMES)
    .optional()
    .default([]),
  delete: z
    .array(designFrameIdSchema)
    .max(DESIGN_MAX_FRAMES)
    .optional()
    .default([]),
})

export function applyDesignRevision(
  document: DesignCanvasDocument,
  scope: RevisionScope,
  output: string,
): DesignCanvasDocument {
  const patch = revisionSchema.parse(JSON.parse(output))
  const expected = [...scope.frameIds].sort().join(',')
  if (scope.action === 'replace') {
    if (
      patch.add.length ||
      patch.delete.length ||
      patch.replace
        .map((edit) => edit.frameId)
        .sort()
        .join(',') !== expected
    )
      throw new Error('Revision changes frames outside the requested scope.')
    if (
      !scope.allowResize &&
      patch.replace.some(
        (edit) => edit.width !== undefined || edit.height !== undefined,
      )
    )
      throw new Error('Frame resize was not requested.')
    const updated = applySourceEdits(
      document,
      patch.replace.map(({ frameId, html }) => ({ frameId, html })),
    )
    if (!scope.allowResize) return updated
    return validateDesignDocument({
      ...updated,
      frames: updated.frames.map((frame) => {
        const edit = patch.replace.find((item) => item.frameId === frame.id)
        return edit
          ? {
              ...frame,
              width: edit.width ?? frame.width,
              height: edit.height ?? frame.height,
            }
          : frame
      }),
    })
  }
  if (scope.action === 'delete') {
    if (
      patch.add.length ||
      patch.replace.length ||
      patch.delete.sort().join(',') !== expected
    )
      throw new Error('Invalid deletion scope.')
    return validateDesignDocument({
      ...document,
      frames: document.frames.filter(
        (frame) => !patch.delete.includes(frame.id),
      ),
    })
  }
  if (patch.replace.length || patch.delete.length || patch.add.length !== 1)
    throw new Error('Expected exactly one new frame.')
  const frame = patch.add[0]
  if (document.frames.some((existing) => existing.id === frame.id))
    throw new Error('New frame ID must be unique.')
  const x =
    Math.max(
      ...document.frames.map(
        (existing) => existing.position.x + existing.width,
      ),
    ) + DESIGN_FRAME_GAP_PX
  return validateDesignDocument({
    ...document,
    frames: [
      ...document.frames,
      {
        ...frame,
        html: finalizeFrameDocument(frame.html),
        position: { x, y: 0 },
      },
    ],
  })
}
