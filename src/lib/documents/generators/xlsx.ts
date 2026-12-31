import ExcelJS from 'exceljs'
import {
  neutralizeCsvLeadingChar,
  validateSpreadsheetFormula,
} from '../formula-safety'
import {
  sanitizeWorksheetName,
  type XlsxCellInput,
  type XlsxDocumentSpec,
} from '../spec'

const COLORS = {
  ink: 'FF111111',
  body: 'FF222222',
  headerFill: 'FFF6F5F4',
  totalFill: 'FFF9F8F7',
  border: 'FFE2E0DD',
  headerBorder: 'FFB8B4AE',
} as const

function parseIsoDateUtc(raw: string): Date {
  const normalized = raw.length === 10 ? `${raw}T00:00:00.000Z` : raw
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) {
    throw new Error(`Invalid date cell value: ${raw}`)
  }
  return date
}

function applyCellBorder(
  cell: ExcelJS.Cell,
  options: { isHeader?: boolean; isTotalRow?: boolean },
) {
  if (options.isHeader) {
    cell.border = {
      top: { style: 'thin', color: { argb: COLORS.border } },
      bottom: { style: 'medium', color: { argb: COLORS.headerBorder } },
      left: { style: 'hair', color: { argb: COLORS.border } },
      right: { style: 'hair', color: { argb: COLORS.border } },
    }
    return
  }
  cell.border = {
    top: options.isTotalRow
      ? { style: 'thin', color: { argb: COLORS.headerBorder } }
      : undefined,
    bottom: {
      style: options.isTotalRow ? 'double' : 'thin',
      color: { argb: options.isTotalRow ? COLORS.headerBorder : COLORS.border },
    },
    left: { style: 'hair', color: { argb: COLORS.border } },
    right: { style: 'hair', color: { argb: COLORS.border } },
  }
}

function writeCellValue(
  cell: ExcelJS.Cell,
  input: XlsxCellInput,
  columnAlign: 'left' | 'center' | 'right' | undefined,
  columnNumFmt: string | undefined,
  allowedSheetNames: readonly string[],
): { hasFormula: boolean; explicitBold: boolean } {
  if (input === null || input === undefined) {
    cell.value = null
    return { hasFormula: false, explicitBold: false }
  }
  if (typeof input === 'string') {
    cell.value = neutralizeCsvLeadingChar(input)
    cell.alignment = {
      horizontal: columnAlign ?? 'left',
      vertical: 'middle',
      wrapText: true,
    }
    return { hasFormula: false, explicitBold: false }
  }
  if (typeof input === 'number') {
    cell.value = input
    cell.numFmt = columnNumFmt ?? '#,##0.##'
    cell.alignment = { horizontal: columnAlign ?? 'right', vertical: 'middle' }
    return { hasFormula: false, explicitBold: false }
  }
  if (typeof input === 'boolean') {
    cell.value = input
    cell.alignment = {
      horizontal: columnAlign ?? 'center',
      vertical: 'middle',
    }
    return { hasFormula: false, explicitBold: false }
  }

  if ('formula' in input && typeof input.formula === 'string') {
    const check = validateSpreadsheetFormula(input.formula, allowedSheetNames)
    if (!check.ok) {
      throw new Error(`Unsafe or invalid formula: ${check.reason}`)
    }
    // Never supply a fabricated cached result; Excel/Sheets recalculates on load.
    cell.value = { formula: check.formula }
    const fmt = input.numFmt ?? columnNumFmt
    if (fmt) {
      cell.numFmt = fmt
    }
    cell.alignment = {
      horizontal: input.align ?? columnAlign ?? 'right',
      vertical: 'middle',
    }
    return { hasFormula: true, explicitBold: Boolean(input.bold) }
  }

  if ('type' in input && input.type === 'text') {
    cell.value = neutralizeCsvLeadingChar(input.value)
    cell.alignment = {
      horizontal: input.align ?? columnAlign ?? 'left',
      vertical: 'middle',
      wrapText: true,
    }
    return { hasFormula: false, explicitBold: Boolean(input.bold) }
  }

  if ('type' in input && input.type === 'number') {
    cell.value = input.value
    cell.numFmt = input.numFmt ?? columnNumFmt ?? '#,##0.##'
    cell.alignment = {
      horizontal: input.align ?? columnAlign ?? 'right',
      vertical: 'middle',
    }
    return { hasFormula: false, explicitBold: Boolean(input.bold) }
  }

  if ('type' in input && input.type === 'boolean') {
    cell.value = input.value
    cell.alignment = {
      horizontal: input.align ?? columnAlign ?? 'center',
      vertical: 'middle',
    }
    return { hasFormula: false, explicitBold: Boolean(input.bold) }
  }

  if ('type' in input && input.type === 'date') {
    cell.value = parseIsoDateUtc(input.value)
    cell.numFmt = input.numFmt ?? 'yyyy-mm-dd'
    cell.alignment = {
      horizontal: input.align ?? columnAlign ?? 'center',
      vertical: 'middle',
    }
    return { hasFormula: false, explicitBold: Boolean(input.bold) }
  }

  cell.value = null
  return { hasFormula: false, explicitBold: false }
}

export async function generateXlsxBuffer(
  spec: XlsxDocumentSpec,
  signal?: AbortSignal,
): Promise<Buffer> {
  signal?.throwIfAborted()
  const workbook = new ExcelJS.Workbook()
  workbook.creator = spec.metadata?.author ?? 'ZonaLLM'
  workbook.title = spec.title
  workbook.subject = spec.metadata?.subject ?? spec.title
  workbook.created = new Date()
  workbook.modified = new Date()
  workbook.calcProperties.fullCalcOnLoad = true

  const usedNames = new Set<string>()
  const canonicalNames = spec.worksheets.map((ws) =>
    sanitizeWorksheetName(ws.name, usedNames),
  )

  const sheetNameMap = new Map<string, string>()
  for (let i = 0; i < spec.worksheets.length; i += 1) {
    sheetNameMap.set(
      spec.worksheets[i].name.trim().toLowerCase(),
      canonicalNames[i],
    )
    sheetNameMap.set(canonicalNames[i].toLowerCase(), canonicalNames[i])
  }
  const allowedSheetNames = Array.from(
    new Set([
      ...canonicalNames,
      ...spec.worksheets.map((ws) => ws.name.trim()),
    ]),
  )

  for (let wsIdx = 0; wsIdx < spec.worksheets.length; wsIdx += 1) {
    signal?.throwIfAborted()
    const wsSpec = spec.worksheets[wsIdx]
    const sheetName = canonicalNames[wsIdx]
    const sheet = workbook.addWorksheet(sheetName, {
      views: wsSpec.freezeHeader
        ? [{ state: 'frozen', ySplit: 1, showGridLines: true }]
        : [{ showGridLines: true }],
    })

    sheet.columns = wsSpec.columns.map((col, idx) => ({
      header: col.header,
      key: `col_${idx}`,
      width: Math.min(
        60,
        Math.max(8, col.width ?? Math.max(col.header.length + 4, 14)),
      ),
    }))

    const headerRow = sheet.getRow(1)
    headerRow.height = 26
    for (let colIdx = 0; colIdx < wsSpec.columns.length; colIdx += 1) {
      const col = wsSpec.columns[colIdx]
      const cell = headerRow.getCell(colIdx + 1)
      cell.value = neutralizeCsvLeadingChar(col.header)
      cell.font = {
        name: 'Calibri',
        size: 11,
        bold: true,
        color: { argb: COLORS.ink },
      }
      cell.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: COLORS.headerFill },
      }
      cell.alignment = {
        horizontal: col.align ?? 'left',
        vertical: 'middle',
        wrapText: true,
      }
      applyCellBorder(cell, { isHeader: true })
    }

    for (let rowIdx = 0; rowIdx < wsSpec.rows.length; rowIdx += 1) {
      signal?.throwIfAborted()
      const rowData = wsSpec.rows[rowIdx]
      const excelRow = sheet.getRow(rowIdx + 2)
      let rowHasFormula = false
      let rowFirstText = ''

      for (let colIdx = 0; colIdx < wsSpec.columns.length; colIdx += 1) {
        const colSpec = wsSpec.columns[colIdx]
        const cellInput = colIdx < rowData.length ? rowData[colIdx] : null
        const cell = excelRow.getCell(colIdx + 1)
        const outcome = writeCellValue(
          cell,
          cellInput,
          colSpec.align,
          colSpec.numFmt,
          allowedSheetNames,
        )
        if (colIdx === 0 && typeof cell.value === 'string') {
          rowFirstText = cell.value.trim().toLowerCase()
        }
        if (outcome.hasFormula) rowHasFormula = true
        cell.font = {
          name: 'Calibri',
          size: 10.5,
          bold: outcome.explicitBold,
          color: { argb: COLORS.body },
        }
      }

      const isTotalRow =
        spec.style === 'financial' &&
        rowHasFormula &&
        /^(total|jumlah|subtotal|grand total|net)/.test(rowFirstText)

      for (let colIdx = 0; colIdx < wsSpec.columns.length; colIdx += 1) {
        const cell = excelRow.getCell(colIdx + 1)
        if (isTotalRow) {
          cell.font = {
            ...cell.font,
            bold: true,
            color: { argb: COLORS.ink },
          }
          cell.fill = {
            type: 'pattern',
            pattern: 'solid',
            fgColor: { argb: COLORS.totalFill },
          }
        }
        applyCellBorder(cell, { isTotalRow })
      }
      excelRow.height = 20
    }
  }

  const rawBuffer = await workbook.xlsx.writeBuffer()
  return Buffer.from(rawBuffer)
}
