import { z } from 'zod'
import { ARTIFACT_TITLE_MAX_LENGTH } from '../utils/constants'
import { validateSpreadsheetFormula } from './formula-safety'
import {
  MAX_DOCUMENT_BLOCKS,
  MAX_DOCUMENT_FILENAME_LENGTH,
  MAX_DOCUMENT_INLINE_SPANS,
  MAX_DOCUMENT_LIST_ITEMS,
  MAX_DOCUMENT_SPEC_BYTES,
  MAX_DOCUMENT_TABLE_COLUMNS,
  MAX_DOCUMENT_TABLE_ROWS,
  MAX_DOCUMENT_TEXT_LENGTH,
  MAX_XLSX_COLUMNS_PER_SHEET,
  MAX_XLSX_ROWS_PER_SHEET,
  MAX_XLSX_SHEET_NAME_LENGTH,
  MAX_XLSX_TOTAL_CELLS,
  MAX_XLSX_WORKSHEETS,
} from './limits'

export const DOCUMENT_FORMATS = ['pdf', 'docx', 'xlsx'] as const
export type DocumentFormat = (typeof DOCUMENT_FORMATS)[number]

export const DOCUMENT_STYLES = [
  'general',
  'report',
  'proposal',
  'letter',
  'meeting-notes',
  'academic',
  'project-plan',
] as const
export type DocumentStyle = (typeof DOCUMENT_STYLES)[number]

export const XLSX_STYLES = ['general', 'financial'] as const
export type XlsxStyle = (typeof XLSX_STYLES)[number]

export const TEXT_ALIGNMENTS = ['left', 'center', 'right', 'justify'] as const
export type TextAlignment = (typeof TEXT_ALIGNMENTS)[number]

export const CELL_ALIGNMENTS = ['left', 'center', 'right'] as const
export type CellAlignment = (typeof CELL_ALIGNMENTS)[number]

export const ALLOWED_NUMBER_FORMATS = [
  'General',
  '#,##0',
  '#,##0.00',
  '0.0%',
  '0.00%',
  '"Rp" #,##0',
  '"Rp" #,##0.00',
  '"$" #,##0',
  '"$" #,##0.00',
  'yyyy-mm-dd',
  'dd/mm/yyyy',
  'dd mmm yyyy',
] as const
export type AllowedNumberFormat = (typeof ALLOWED_NUMBER_FORMATS)[number]

const RESERVED_WINDOWS_NAMES = /^(?:CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])(?:\.|$)/i

export function sanitizeControlChars(text: string): string {
  let out = ''
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i)
    if (
      code <= 0x08 ||
      code === 0x0b ||
      code === 0x0c ||
      (code >= 0x0e && code <= 0x1f) ||
      code === 0x7f
    ) {
      continue
    }
    out += text[i]
  }
  return out
}

export function sanitizeDocumentFilename(
  raw: string | undefined,
  format: DocumentFormat,
  fallbackTitle?: string,
): string {
  const ext = `.${format}`
  const source = raw?.trim() || fallbackTitle?.trim() || 'document'
  const base = source.split('/').pop()?.split('\\').pop() ?? source
  const withoutKnownExt = base.replace(/\.(pdf|docx|xlsx|doc|xls|txt|md)$/i, '')
  const cleaned = sanitizeControlChars(withoutKnownExt)
    .replace(/\.\./g, '')
    .replace(/["<>:|?*]/g, '')
    .replace(/[^a-zA-Z0-9._\- ]/g, '-')
    .replace(/\s+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, MAX_DOCUMENT_FILENAME_LENGTH - ext.length)

  const stem =
    !cleaned || RESERVED_WINDOWS_NAMES.test(cleaned)
      ? `document-${format}`
      : cleaned
  return `${stem}${ext}`
}

export function sanitizeWorksheetName(
  raw: string,
  existing: Set<string>,
): string {
  const cleaned = sanitizeControlChars(raw)
    .replace(/[[\]:*?/\\]/g, ' ')
    .replace(/^'+|'+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const base = (cleaned || 'Sheet').slice(0, MAX_XLSX_SHEET_NAME_LENGTH)
  let candidate = base
  let counter = 2
  while (existing.has(candidate.toLowerCase())) {
    const suffix = ` ${counter}`
    candidate = `${base.slice(0, MAX_XLSX_SHEET_NAME_LENGTH - suffix.length)}${suffix}`
    counter += 1
  }
  existing.add(candidate.toLowerCase())
  return candidate
}

const safeText = (max = MAX_DOCUMENT_TEXT_LENGTH) =>
  z
    .string()
    .max(max)
    .transform((value) => sanitizeControlChars(value))

export const inlineSpanSchema = z
  .object({
    text: safeText(5_000),
    bold: z.boolean().optional(),
    italic: z.boolean().optional(),
    underline: z.boolean().optional(),
    code: z.boolean().optional(),
  })
  .strict()

export type InlineSpan = z.infer<typeof inlineSpanSchema>

export const richTextSchema = z.union([
  safeText(),
  z.array(inlineSpanSchema).min(1).max(MAX_DOCUMENT_INLINE_SPANS),
])

export type RichText = z.infer<typeof richTextSchema>

export function richTextToPlainText(value: RichText): string {
  if (typeof value === 'string') return value
  return value.map((span) => span.text).join('')
}

export function richTextToSpans(value: RichText): InlineSpan[] {
  if (typeof value === 'string') return [{ text: value }]
  return value
}

export const documentMetadataSchema = z
  .object({
    author: safeText(120).optional(),
    subject: safeText(200).optional(),
    date: safeText(64).optional(),
    keywords: z.array(safeText(40)).max(12).optional(),
  })
  .strict()

export type DocumentMetadata = z.infer<typeof documentMetadataSchema>

export const headingBlockSchema = z
  .object({
    type: z.literal('heading'),
    level: z.union([z.literal(1), z.literal(2), z.literal(3)]),
    text: safeText(300).refine((v) => v.trim().length > 0, {
      message: 'Heading text cannot be empty',
    }),
  })
  .strict()

export const paragraphBlockSchema = z
  .object({
    type: z.literal('paragraph'),
    text: richTextSchema,
    align: z.enum(TEXT_ALIGNMENTS).optional(),
  })
  .strict()

export const listBlockSchema = z
  .object({
    type: z.literal('list'),
    ordered: z.boolean().default(false),
    items: z.array(richTextSchema).min(1).max(MAX_DOCUMENT_LIST_ITEMS),
  })
  .strict()

export const tableBlockSchema = z
  .object({
    type: z.literal('table'),
    headers: z.array(safeText(200)).min(1).max(MAX_DOCUMENT_TABLE_COLUMNS),
    rows: z
      .array(z.array(safeText(2_000)).max(MAX_DOCUMENT_TABLE_COLUMNS))
      .max(MAX_DOCUMENT_TABLE_ROWS),
    columnWidths: z
      .array(z.number().positive().max(100))
      .max(MAX_DOCUMENT_TABLE_COLUMNS)
      .optional(),
  })
  .strict()
  .superRefine((table, ctx) => {
    const colCount = table.headers.length
    if (table.columnWidths && table.columnWidths.length !== colCount) {
      ctx.addIssue({
        code: 'custom',
        path: ['columnWidths'],
        message: 'columnWidths length must match headers length',
      })
    }
    for (let rowIdx = 0; rowIdx < table.rows.length; rowIdx += 1) {
      if (table.rows[rowIdx].length !== colCount) {
        ctx.addIssue({
          code: 'custom',
          path: ['rows', rowIdx],
          message: `Table row ${rowIdx + 1} has ${table.rows[rowIdx].length} cells; expected ${colCount}`,
        })
        break
      }
    }
  })

export const calloutBlockSchema = z
  .object({
    type: z.literal('callout'),
    title: safeText(160).optional(),
    text: richTextSchema,
  })
  .strict()

export const dividerBlockSchema = z
  .object({
    type: z.literal('divider'),
  })
  .strict()

export const pageBreakBlockSchema = z
  .object({
    type: z.literal('page-break'),
  })
  .strict()

export const letterHeaderBlockSchema = z
  .object({
    type: z.literal('letter-header'),
    sender: z.array(safeText(160)).max(6).optional(),
    date: safeText(80).optional(),
    recipient: z.array(safeText(160)).max(6).optional(),
    subject: safeText(200).optional(),
  })
  .strict()

export const signaturePartySchema = z
  .object({
    label: safeText(120),
    name: safeText(120).optional(),
    role: safeText(120).optional(),
  })
  .strict()

export const signatureBlockSchema = z
  .object({
    type: z.literal('signature-block'),
    parties: z.array(signaturePartySchema).min(1).max(4),
  })
  .strict()

export const documentBlockSchema = z.discriminatedUnion('type', [
  headingBlockSchema,
  paragraphBlockSchema,
  listBlockSchema,
  tableBlockSchema,
  calloutBlockSchema,
  dividerBlockSchema,
  pageBreakBlockSchema,
  letterHeaderBlockSchema,
  signatureBlockSchema,
])

export type DocumentBlock = z.infer<typeof documentBlockSchema>

const proseDocumentBaseSchema = z
  .object({
    title: safeText(ARTIFACT_TITLE_MAX_LENGTH).refine(
      (v) => v.trim().length > 0,
      { message: 'Document title cannot be empty' },
    ),
    subtitle: safeText(300).optional(),
    fileName: safeText(MAX_DOCUMENT_FILENAME_LENGTH).optional(),
    style: z.enum(DOCUMENT_STYLES).default('general'),
    metadata: documentMetadataSchema.optional(),
    headerText: safeText(120).optional(),
    footerText: safeText(120).optional(),
    showPageNumbers: z.boolean().optional(),
    language: z.enum(['id', 'en']).default('id'),
    blocks: z.array(documentBlockSchema).min(1).max(MAX_DOCUMENT_BLOCKS),
  })
  .strict()

export const pdfDocumentSpecSchema = proseDocumentBaseSchema.extend({
  format: z.literal('pdf'),
})

export type PdfDocumentSpec = z.infer<typeof pdfDocumentSpecSchema>

export const docxDocumentSpecSchema = proseDocumentBaseSchema.extend({
  format: z.literal('docx'),
})

export type DocxDocumentSpec = z.infer<typeof docxDocumentSpecSchema>

export const numberFormatSchema = z.enum(ALLOWED_NUMBER_FORMATS)

const isoDatePattern =
  /^\d{4}-\d{2}-\d{2}(?:[T ]\d{2}:\d{2}(?::\d{2})?(?:Z|[+-]\d{2}:\d{2})?)?$/

export const xlsxCellSchema = z.union([
  safeText(5_000),
  z.number().finite(),
  z.boolean(),
  z.null(),
  z
    .object({
      type: z.literal('text'),
      value: safeText(5_000),
      bold: z.boolean().optional(),
      align: z.enum(CELL_ALIGNMENTS).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('number'),
      value: z.number().finite(),
      numFmt: numberFormatSchema.optional(),
      bold: z.boolean().optional(),
      align: z.enum(CELL_ALIGNMENTS).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('boolean'),
      value: z.boolean(),
      bold: z.boolean().optional(),
      align: z.enum(CELL_ALIGNMENTS).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('date'),
      value: z.string().regex(isoDatePattern, 'Use ISO date format YYYY-MM-DD'),
      numFmt: z.enum(['yyyy-mm-dd', 'dd/mm/yyyy', 'dd mmm yyyy']).optional(),
      bold: z.boolean().optional(),
      align: z.enum(CELL_ALIGNMENTS).optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('formula').optional(),
      formula: z.string().min(1).max(500),
      numFmt: numberFormatSchema.optional(),
      bold: z.boolean().optional(),
      align: z.enum(CELL_ALIGNMENTS).optional(),
    })
    .strict(),
])

export type XlsxCellInput = z.infer<typeof xlsxCellSchema>

export const xlsxColumnSchema = z
  .object({
    header: safeText(120),
    width: z.number().min(6).max(60).optional(),
    align: z.enum(CELL_ALIGNMENTS).optional(),
    numFmt: numberFormatSchema.optional(),
  })
  .strict()

export type XlsxColumnSpec = z.infer<typeof xlsxColumnSchema>

export const xlsxWorksheetSchema = z
  .object({
    name: safeText(80).refine((v) => v.trim().length > 0, {
      message: 'Worksheet name cannot be empty',
    }),
    freezeHeader: z.boolean().default(true),
    columns: z.array(xlsxColumnSchema).min(1).max(MAX_XLSX_COLUMNS_PER_SHEET),
    rows: z
      .array(z.array(xlsxCellSchema).max(MAX_XLSX_COLUMNS_PER_SHEET))
      .max(MAX_XLSX_ROWS_PER_SHEET),
  })
  .strict()

export type XlsxWorksheetSpec = z.infer<typeof xlsxWorksheetSchema>

export const xlsxDocumentSpecSchema = z
  .object({
    format: z.literal('xlsx'),
    title: safeText(ARTIFACT_TITLE_MAX_LENGTH).refine(
      (v) => v.trim().length > 0,
      { message: 'Workbook title cannot be empty' },
    ),
    fileName: safeText(MAX_DOCUMENT_FILENAME_LENGTH).optional(),
    style: z.enum(XLSX_STYLES).default('general'),
    metadata: documentMetadataSchema.optional(),
    worksheets: z.array(xlsxWorksheetSchema).min(1).max(MAX_XLSX_WORKSHEETS),
  })
  .strict()
  .superRefine((workbook, ctx) => {
    const usedNames = new Set<string>()
    const canonicalNames = workbook.worksheets.map((ws) =>
      sanitizeWorksheetName(ws.name, usedNames),
    )
    const rawNames = workbook.worksheets.map((ws) => ws.name.trim())
    const allowedSheetNames = Array.from(
      new Set([...canonicalNames, ...rawNames]),
    )

    let totalCells = 0
    for (let wsIdx = 0; wsIdx < workbook.worksheets.length; wsIdx += 1) {
      const ws = workbook.worksheets[wsIdx]
      const colCount = ws.columns.length
      totalCells += colCount
      for (let rowIdx = 0; rowIdx < ws.rows.length; rowIdx += 1) {
        const row = ws.rows[rowIdx]
        if (row.length > colCount) {
          ctx.addIssue({
            code: 'custom',
            path: ['worksheets', wsIdx, 'rows', rowIdx],
            message: `Worksheet "${ws.name}" row ${rowIdx + 1} has ${row.length} cells; expected at most ${colCount}`,
          })
          return
        }
        totalCells += row.length
        if (totalCells > MAX_XLSX_TOTAL_CELLS) {
          ctx.addIssue({
            code: 'custom',
            path: ['worksheets', wsIdx, 'rows', rowIdx],
            message: `Workbook exceeds maximum of ${MAX_XLSX_TOTAL_CELLS} total cells`,
          })
          return
        }
        for (let colIdx = 0; colIdx < row.length; colIdx += 1) {
          const cell = row[colIdx]
          if (
            cell &&
            typeof cell === 'object' &&
            'formula' in cell &&
            typeof cell.formula === 'string'
          ) {
            const check = validateSpreadsheetFormula(
              cell.formula,
              allowedSheetNames,
            )
            if (!check.ok) {
              ctx.addIssue({
                code: 'custom',
                path: ['worksheets', wsIdx, 'rows', rowIdx, colIdx, 'formula'],
                message: check.reason,
              })
            }
          }
          if (
            cell &&
            typeof cell === 'object' &&
            'type' in cell &&
            cell.type === 'date'
          ) {
            const parsedDate = new Date(
              cell.value.length === 10
                ? `${cell.value}T00:00:00.000Z`
                : cell.value,
            )
            if (Number.isNaN(parsedDate.getTime())) {
              ctx.addIssue({
                code: 'custom',
                path: ['worksheets', wsIdx, 'rows', rowIdx, colIdx, 'value'],
                message: `Invalid date value "${cell.value}"`,
              })
            }
          }
        }
      }
    }
  })

export type XlsxDocumentSpec = z.infer<typeof xlsxDocumentSpecSchema>

export const documentSpecSchema = z.discriminatedUnion('format', [
  pdfDocumentSpecSchema,
  docxDocumentSpecSchema,
  xlsxDocumentSpecSchema,
])

export type DocumentSpec = z.infer<typeof documentSpecSchema>

export function parseDocumentSpec(
  raw: unknown,
):
  | { ok: true; spec: DocumentSpec; byteSize: number }
  | { ok: false; issues: string[] } {
  let byteSize = 0
  try {
    const serialized = JSON.stringify(raw)
    if (typeof serialized !== 'string') {
      return {
        ok: false,
        issues: ['Document specification must be JSON-serializable'],
      }
    }
    byteSize = new TextEncoder().encode(serialized).byteLength
  } catch {
    return {
      ok: false,
      issues: ['Document specification must be JSON-serializable'],
    }
  }

  if (byteSize > MAX_DOCUMENT_SPEC_BYTES) {
    return {
      ok: false,
      issues: [
        `Document specification exceeds ${MAX_DOCUMENT_SPEC_BYTES} bytes limit`,
      ],
    }
  }

  const parsed = documentSpecSchema.safeParse(raw)
  if (!parsed.success) {
    return {
      ok: false,
      issues: parsed.error.issues.slice(0, 8).map((issue) => {
        const path = issue.path.length > 0 ? `${issue.path.join('.')}: ` : ''
        return `${path}${issue.message}`
      }),
    }
  }

  return { ok: true, spec: parsed.data, byteSize }
}
