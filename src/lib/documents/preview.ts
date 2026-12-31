import ExcelJS from 'exceljs'
import mammoth from 'mammoth'
import {
  MAX_PREVIEW_DOCX_HTML_BYTES,
  MAX_PREVIEW_XLSX_COLUMNS,
  MAX_PREVIEW_XLSX_ROWS,
  MAX_XLSX_WORKSHEETS,
} from './limits'

export type PreviewInlineRun = {
  text: string
  bold?: boolean
  italic?: boolean
  underline?: boolean
  code?: boolean
}

export type DocxPreviewNode =
  | { type: 'heading'; level: 1 | 2 | 3 | 4; runs: PreviewInlineRun[] }
  | { type: 'paragraph'; runs: PreviewInlineRun[] }
  | { type: 'list'; ordered: boolean; items: PreviewInlineRun[][] }
  | {
      type: 'table'
      rows: Array<{
        isHeader: boolean
        cells: Array<{ runs: PreviewInlineRun[]; colSpan?: number }>
      }>
    }
  | { type: 'hr' }

export type DocxPreviewData = {
  kind: 'docx'
  fileName: string
  fileSize: number
  nodes: DocxPreviewNode[]
  truncated: boolean
  limitationNote: string
}

export type XlsxPreviewCell = {
  type: 'empty' | 'text' | 'number' | 'boolean' | 'date' | 'formula'
  value: string | number | boolean | null
  formatted: string | null
  formula: string | null
  align: 'left' | 'center' | 'right'
  bold: boolean
  isHeader: boolean
}

export type XlsxPreviewRow = {
  rowNumber: number
  cells: XlsxPreviewCell[]
}

export type XlsxPreviewSheet = {
  name: string
  totalRows: number
  totalColumns: number
  displayedRows: number
  displayedColumns: number
  truncated: boolean
  freezeHeader: boolean
  hasUncachedFormulas: boolean
  columnWidths: number[]
  rows: XlsxPreviewRow[]
}

export type XlsxPreviewData = {
  kind: 'xlsx'
  fileName: string
  fileSize: number
  sheets: XlsxPreviewSheet[]
  truncatedSheets: boolean
}

export type PdfPreviewData = {
  kind: 'pdf'
  fileName: string
  fileSize: number
  url: string
}

export type NativeDocumentPreviewData =
  | PdfPreviewData
  | DocxPreviewData
  | XlsxPreviewData

const FORBIDDEN_CONTAINER_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
])

const MAX_PREVIEW_DOCX_NODES = 600

function decodeHtmlEntities(raw: string): string {
  return raw
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex: string) => {
      const code = Number.parseInt(hex, 16)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ''
    })
    .replace(/&#(\d+);/g, (_m, dec: string) => {
      const code = Number.parseInt(dec, 10)
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff
        ? String.fromCodePoint(code)
        : ''
    })
}

type FormatFlags = {
  bold: boolean
  italic: boolean
  underline: boolean
  code: boolean
}

function appendRun(runs: PreviewInlineRun[], text: string, flags: FormatFlags) {
  if (!text) return
  const last = runs.at(-1)
  if (
    last &&
    Boolean(last.bold) === flags.bold &&
    Boolean(last.italic) === flags.italic &&
    Boolean(last.underline) === flags.underline &&
    Boolean(last.code) === flags.code
  ) {
    last.text += text
    return
  }
  const run: PreviewInlineRun = { text }
  if (flags.bold) run.bold = true
  if (flags.italic) run.italic = true
  if (flags.underline) run.underline = true
  if (flags.code) run.code = true
  runs.push(run)
}

function parseSafeSpan(
  attrs: string,
  name: 'colspan' | 'rowspan',
): number | undefined {
  const match = new RegExp(
    `\\b${name}\\s*=\\s*(?:"(\\d+)"|'(\\d+)'|(\\d+))`,
    'i',
  ).exec(attrs)
  const raw = match?.[1] ?? match?.[2] ?? match?.[3]
  if (!raw) return undefined
  const num = Number.parseInt(raw, 10)
  return Number.isFinite(num) && num > 1 && num <= 20 ? num : undefined
}

export function parseSanitizedDocxHtml(html: string): {
  nodes: DocxPreviewNode[]
  truncated: boolean
} {
  const boundedHtml =
    html.length > MAX_PREVIEW_DOCX_HTML_BYTES
      ? html.slice(0, MAX_PREVIEW_DOCX_HTML_BYTES)
      : html
  let truncated = html.length > MAX_PREVIEW_DOCX_HTML_BYTES

  const nodes: DocxPreviewNode[] = []
  const tokenPattern =
    /<!--[\s\S]*?-->|<\/?([a-zA-Z][a-zA-Z0-9]*)\b([^>]*)>|([^<]+)/g

  let forbiddenDepth = 0
  const flags: FormatFlags = {
    bold: false,
    italic: false,
    underline: false,
    code: false,
  }
  const formatStack: Array<keyof FormatFlags> = []
  let activeHeading: (1 | 2 | 3 | 4) | null = null
  let activeParagraph: PreviewInlineRun[] | null = null
  let activeList: { ordered: boolean; items: PreviewInlineRun[][] } | null =
    null
  let activeListItem: PreviewInlineRun[] | null = null
  let activeTable: {
    rows: Array<{
      isHeader: boolean
      cells: Array<{ runs: PreviewInlineRun[]; colSpan?: number }>
    }>
  } | null = null
  let activeTableRow: {
    isHeader: boolean
    cells: Array<{ runs: PreviewInlineRun[]; colSpan?: number }>
  } | null = null
  let activeTableCell: { runs: PreviewInlineRun[]; colSpan?: number } | null =
    null
  let inThead = false

  const targetRuns = (): PreviewInlineRun[] | null => {
    if (activeTableCell) return activeTableCell.runs
    if (activeListItem) return activeListItem
    if (activeParagraph) return activeParagraph
    return null
  }

  const pushNode = (node: DocxPreviewNode) => {
    if (nodes.length >= MAX_PREVIEW_DOCX_NODES) {
      truncated = true
      return
    }
    nodes.push(node)
  }

  let match: RegExpExecArray | null = tokenPattern.exec(boundedHtml)
  while (match !== null) {
    const full = match[0]
    if (full.startsWith('<!--')) {
      match = tokenPattern.exec(boundedHtml)
      continue
    }

    const tagName = match[1]?.toLowerCase()
    const attrs = match[2] ?? ''
    const textNode = match[3]
    match = tokenPattern.exec(boundedHtml)

    if (textNode !== undefined) {
      if (forbiddenDepth > 0) continue
      const decoded = decodeHtmlEntities(textNode)
      const runs = targetRuns()
      if (runs) {
        appendRun(runs, decoded, flags)
      } else if (decoded.trim().length > 0) {
        pushNode({ type: 'paragraph', runs: [{ text: decoded }] })
      }
      continue
    }

    if (!tagName) continue
    const isClosing = full.startsWith('</')
    const isSelfClosing =
      full.endsWith('/>') || tagName === 'br' || tagName === 'hr'

    if (FORBIDDEN_CONTAINER_TAGS.has(tagName)) {
      if (isClosing) forbiddenDepth = Math.max(0, forbiddenDepth - 1)
      else if (!isSelfClosing) forbiddenDepth += 1
      continue
    }
    if (forbiddenDepth > 0) continue

    if (tagName === 'br') {
      const runs = targetRuns()
      if (runs) appendRun(runs, '\n', flags)
      continue
    }
    if (tagName === 'hr') {
      pushNode({ type: 'hr' })
      continue
    }

    if (
      tagName === 'strong' ||
      tagName === 'b' ||
      tagName === 'em' ||
      tagName === 'i' ||
      tagName === 'u' ||
      tagName === 'code'
    ) {
      const key: keyof FormatFlags =
        tagName === 'strong' || tagName === 'b'
          ? 'bold'
          : tagName === 'em' || tagName === 'i'
            ? 'italic'
            : tagName === 'u'
              ? 'underline'
              : 'code'
      if (!isClosing) {
        formatStack.push(key)
        flags[key] = true
      } else {
        const lastIdx = formatStack.lastIndexOf(key)
        if (lastIdx >= 0) formatStack.splice(lastIdx, 1)
        flags[key] = formatStack.includes(key)
      }
      continue
    }

    if (/^h[1-6]$/.test(tagName)) {
      if (!isClosing) {
        const levelNum = Number.parseInt(tagName[1], 10)
        activeHeading = Math.min(4, Math.max(1, levelNum)) as 1 | 2 | 3 | 4
        activeParagraph = []
      } else if (activeHeading && activeParagraph) {
        const hasText = activeParagraph.some((r) => r.text.trim().length > 0)
        if (hasText) {
          pushNode({
            type: 'heading',
            level: activeHeading,
            runs: activeParagraph,
          })
        }
        activeHeading = null
        activeParagraph = null
      }
      continue
    }

    if (tagName === 'p' || tagName === 'blockquote' || tagName === 'pre') {
      if (!isClosing) {
        if (!activeTableCell && !activeListItem) {
          activeParagraph = []
        }
      } else if (activeTableCell) {
        if (activeTableCell.runs.length > 0) {
          appendRun(activeTableCell.runs, '\n', flags)
        }
      } else if (!activeListItem && activeParagraph) {
        const hasText = activeParagraph.some((r) => r.text.trim().length > 0)
        if (hasText) {
          pushNode({ type: 'paragraph', runs: activeParagraph })
        }
        activeParagraph = null
      }
      continue
    }

    if (tagName === 'ul' || tagName === 'ol') {
      if (!isClosing) {
        activeList = { ordered: tagName === 'ol', items: [] }
      } else if (activeList) {
        if (activeList.items.length > 0) {
          pushNode({
            type: 'list',
            ordered: activeList.ordered,
            items: activeList.items,
          })
        }
        activeList = null
      }
      continue
    }

    if (tagName === 'li') {
      if (!isClosing) {
        activeListItem = []
      } else if (activeList && activeListItem) {
        if (activeListItem.some((r) => r.text.trim().length > 0)) {
          activeList.items.push(activeListItem)
        }
        activeListItem = null
      }
      continue
    }

    if (tagName === 'table') {
      if (!isClosing) {
        activeTable = { rows: [] }
      } else if (activeTable) {
        if (activeTable.rows.length > 0) {
          pushNode({ type: 'table', rows: activeTable.rows })
        }
        activeTable = null
      }
      continue
    }

    if (tagName === 'thead') {
      inThead = !isClosing
      continue
    }

    if (tagName === 'tr') {
      if (!isClosing) {
        activeTableRow = { isHeader: inThead, cells: [] }
      } else if (activeTable && activeTableRow) {
        if (activeTableRow.cells.length > 0) {
          activeTable.rows.push(activeTableRow)
        }
        activeTableRow = null
      }
      continue
    }

    if (tagName === 'th' || tagName === 'td') {
      if (!isClosing) {
        if (activeTableRow && tagName === 'th') {
          activeTableRow.isHeader = true
        }
        const colSpan = parseSafeSpan(attrs, 'colspan')
        activeTableCell = { runs: [], ...(colSpan ? { colSpan } : {}) }
      } else if (activeTableRow && activeTableCell) {
        const cleanedRuns = [...activeTableCell.runs]
        while (
          cleanedRuns.length > 0 &&
          cleanedRuns[cleanedRuns.length - 1].text === '\n'
        ) {
          cleanedRuns.pop()
        }
        activeTableRow.cells.push({
          ...activeTableCell,
          runs: cleanedRuns,
        })
        activeTableCell = null
      }
    }
  }

  return { nodes, truncated }
}

export async function buildDocxPreview(
  bytes: Uint8Array,
  fileName: string,
  fileSize: number,
): Promise<DocxPreviewData> {
  const result = await mammoth.convertToHtml({
    buffer: Buffer.from(bytes),
  })
  const parsed = parseSanitizedDocxHtml(result.value)
  return {
    kind: 'docx',
    fileName,
    fileSize,
    nodes: parsed.nodes,
    truncated: parsed.truncated,
    limitationNote:
      'Pratinjau menampilkan struktur dan teks dari file DOCX asli. Tata letak halaman, margin, header, footer, dan tanda tangan dapat sedikit berbeda saat dibuka di Microsoft Word atau LibreOffice.',
  }
}

function formatNumericValue(value: number, numFmt?: string): string {
  if (!numFmt || numFmt === 'General') {
    return Number.isInteger(value)
      ? new Intl.NumberFormat('id-ID').format(value)
      : new Intl.NumberFormat('id-ID', { maximumFractionDigits: 4 }).format(
          value,
        )
  }
  if (numFmt.includes('%')) {
    const digits = numFmt.includes('0.00%') ? 2 : 1
    return `${(value * 100).toFixed(digits)}%`
  }
  if (numFmt.includes('Rp')) {
    const digits = numFmt.includes('.00') ? 2 : 0
    return `Rp ${new Intl.NumberFormat('id-ID', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value)}`
  }
  if (numFmt.includes('$')) {
    const digits = numFmt.includes('.00') ? 2 : 0
    return `$${new Intl.NumberFormat('en-US', {
      minimumFractionDigits: digits,
      maximumFractionDigits: digits,
    }).format(value)}`
  }
  const digits = numFmt.includes('.00') ? 2 : 0
  return new Intl.NumberFormat('id-ID', {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  }).format(value)
}

function formatDateValue(date: Date, numFmt?: string): string {
  const y = date.getUTCFullYear()
  const m = String(date.getUTCMonth() + 1).padStart(2, '0')
  const d = String(date.getUTCDate()).padStart(2, '0')
  if (numFmt === 'dd/mm/yyyy') return `${d}/${m}/${y}`
  return `${y}-${m}-${d}`
}

export async function buildXlsxPreview(
  bytes: Uint8Array,
  fileName: string,
  fileSize: number,
): Promise<XlsxPreviewData> {
  const workbook = new ExcelJS.Workbook()
  const copy = new Uint8Array(bytes.byteLength)
  copy.set(bytes)
  await workbook.xlsx.load(copy.buffer)

  const truncatedSheets = workbook.worksheets.length > MAX_XLSX_WORKSHEETS
  const sheets: XlsxPreviewSheet[] = []

  for (const ws of workbook.worksheets.slice(0, MAX_XLSX_WORKSHEETS)) {
    const totalRows = ws.rowCount
    const totalColumns = Math.max(ws.columnCount, 1)
    const displayedRows = Math.min(totalRows, MAX_PREVIEW_XLSX_ROWS)
    const displayedColumns = Math.min(totalColumns, MAX_PREVIEW_XLSX_COLUMNS)
    const freezeView = ws.views?.[0]
    const freezeHeader = Boolean(
      freezeView &&
        'state' in freezeView &&
        freezeView.state === 'frozen' &&
        (freezeView.ySplit ?? 0) >= 1,
    )
    let hasUncachedFormulas = false

    const columnWidths: number[] = []
    for (let c = 1; c <= displayedColumns; c += 1) {
      const col = ws.getColumn(c)
      const w =
        typeof col.width === 'number' && Number.isFinite(col.width)
          ? Math.min(360, Math.max(80, Math.round(col.width * 7.5)))
          : 120
      columnWidths.push(w)
    }

    const rows: XlsxPreviewRow[] = []
    for (let r = 1; r <= displayedRows; r += 1) {
      const excelRow = ws.getRow(r)
      const cells: XlsxPreviewCell[] = []
      const isHeader = r === 1 && freezeHeader
      for (let c = 1; c <= displayedColumns; c += 1) {
        const cell = excelRow.getCell(c)
        const numFmt = typeof cell.numFmt === 'string' ? cell.numFmt : undefined
        const hAlign = cell.alignment?.horizontal
        const align: 'left' | 'center' | 'right' =
          hAlign === 'center' || hAlign === 'right' ? hAlign : 'left'
        const bold = Boolean(cell.font?.bold) || isHeader
        const raw = cell.value

        if (raw === null || raw === undefined) {
          cells.push({
            type: 'empty',
            value: null,
            formatted: '',
            formula: null,
            align,
            bold,
            isHeader,
          })
          continue
        }
        if (typeof raw === 'number') {
          cells.push({
            type: 'number',
            value: raw,
            formatted: formatNumericValue(raw, numFmt),
            formula: null,
            align: hAlign ? align : 'right',
            bold,
            isHeader,
          })
          continue
        }
        if (typeof raw === 'boolean') {
          cells.push({
            type: 'boolean',
            value: raw,
            formatted: raw ? 'TRUE' : 'FALSE',
            formula: null,
            align: hAlign ? align : 'center',
            bold,
            isHeader,
          })
          continue
        }
        if (raw instanceof Date) {
          cells.push({
            type: 'date',
            value: raw.toISOString(),
            formatted: formatDateValue(raw, numFmt),
            formula: null,
            align: hAlign ? align : 'center',
            bold,
            isHeader,
          })
          continue
        }
        if (
          typeof raw === 'object' &&
          'formula' in raw &&
          typeof raw.formula === 'string'
        ) {
          const resultVal = 'result' in raw ? raw.result : undefined
          if (typeof resultVal === 'number') {
            cells.push({
              type: 'formula',
              value: resultVal,
              formatted: formatNumericValue(resultVal, numFmt),
              formula: raw.formula,
              align: hAlign ? align : 'right',
              bold,
              isHeader,
            })
          } else if (typeof resultVal === 'string') {
            cells.push({
              type: 'formula',
              value: resultVal,
              formatted: resultVal,
              formula: raw.formula,
              align,
              bold,
              isHeader,
            })
          } else {
            hasUncachedFormulas = true
            cells.push({
              type: 'formula',
              value: null,
              formatted: `=${raw.formula}`,
              formula: raw.formula,
              align: hAlign ? align : 'right',
              bold,
              isHeader,
            })
          }
          continue
        }
        const text =
          typeof raw === 'string'
            ? raw
            : typeof raw === 'object' &&
                'richText' in raw &&
                Array.isArray(raw.richText)
              ? raw.richText.map((part) => part.text).join('')
              : String(raw)
        cells.push({
          type: 'text',
          value: text,
          formatted: text,
          formula: null,
          align,
          bold,
          isHeader,
        })
      }
      rows.push({ rowNumber: r, cells })
    }

    sheets.push({
      name: ws.name,
      totalRows,
      totalColumns,
      displayedRows,
      displayedColumns,
      truncated:
        totalRows > MAX_PREVIEW_XLSX_ROWS ||
        totalColumns > MAX_PREVIEW_XLSX_COLUMNS,
      freezeHeader,
      hasUncachedFormulas,
      columnWidths,
      rows,
    })
  }

  return {
    kind: 'xlsx',
    fileName,
    fileSize,
    sheets,
    truncatedSheets,
  }
}
