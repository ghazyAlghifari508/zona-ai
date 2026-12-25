import { formatCalcNumber } from './calc'
import type {
  GenerativeUiTableCell,
  GenerativeUiTableColumn,
  GenerativeUiTableProps,
} from './schema'

export type TableRows = GenerativeUiTableProps['rows']
export type TableColumns = GenerativeUiTableProps['columns']
export type TableColumn = GenerativeUiTableColumn

export type TableSort = {
  column: number
  direction: 'asc' | 'desc'
}

export function formatTableCell(
  value: GenerativeUiTableCell,
  format: TableColumn['format'],
  currency?: TableColumn['currency'],
): string {
  if (value === null) return '—'
  if (typeof value === 'string') return value
  if (format === 'currency') {
    return formatCalcNumber(value, {
      style: 'currency',
      currency: currency ?? 'IDR',
    })
  }
  if (format === 'percent') {
    return `${formatCalcNumber(value, { style: 'number' })}%`
  }
  return formatCalcNumber(value, { style: 'number' })
}

function compareCells(
  left: GenerativeUiTableCell,
  right: GenerativeUiTableCell,
): number {
  if (left === null && right === null) return 0
  if (left === null) return 1
  if (right === null) return -1
  if (typeof left === 'number' && typeof right === 'number') {
    return left - right
  }
  return String(left).localeCompare(String(right), 'id-ID', {
    numeric: true,
    sensitivity: 'base',
  })
}

export function sortTableRows(
  rows: TableRows,
  sort: TableSort | null,
): TableRows {
  if (!sort) return rows
  const direction = sort.direction === 'asc' ? 1 : -1
  return rows
    .map((row, index) => ({ row, index }))
    .sort((a, b) => {
      const left = a.row[sort.column] ?? null
      const right = b.row[sort.column] ?? null
      if (left === null && right === null) return a.index - b.index
      if (left === null) return 1
      if (right === null) return -1
      const compared = compareCells(left, right) * direction
      return compared !== 0 ? compared : a.index - b.index
    })
    .map((entry) => entry.row)
}

export function filterTableRows(
  rows: TableRows,
  columns: TableColumns,
  query: string,
): TableRows {
  const needle = query.trim().toLocaleLowerCase('id-ID')
  if (needle.length === 0) return rows
  const activeColumns = columns
    .map((column, index) => ({ column, index }))
    .filter((entry) => entry.column.filterable !== false)
    .map((entry) => entry.index)
  return rows.filter((row) =>
    activeColumns.some((index) => {
      const cell = row[index]
      if (cell === null || cell === undefined) return false
      const text =
        typeof cell === 'number'
          ? formatTableCell(
              cell,
              columns[index]?.format,
              columns[index]?.currency,
            )
          : cell
      return text.toLocaleLowerCase('id-ID').includes(needle)
    }),
  )
}

export function summarizeTableColumn(
  rows: TableRows,
  columnIndex: number,
  summary: NonNullable<TableColumn['summary']>,
): number | null {
  const cells = rows.map((row) => row[columnIndex] ?? null)
  if (summary === 'count') {
    return cells.filter((cell) => cell !== null).length
  }
  const numbers = cells.filter(
    (cell): cell is number => typeof cell === 'number',
  )
  if (numbers.length === 0) return null
  if (summary === 'sum') {
    return numbers.reduce((total, value) => total + value, 0)
  }
  if (summary === 'avg') {
    return numbers.reduce((total, value) => total + value, 0) / numbers.length
  }
  if (summary === 'min') return Math.min(...numbers)
  return Math.max(...numbers)
}

export function formatTableSummary(
  value: number | null,
  column: TableColumn,
): string {
  if (value === null) return '—'
  if (column.summary === 'count') {
    return formatCalcNumber(value, { style: 'number' })
  }
  return formatTableCell(value, column.format ?? 'number', column.currency)
}

export function tableToTsv(columns: TableColumns, rows: TableRows): string {
  const header = columns.map((column) => column.label).join('\t')
  const body = rows.map((row) =>
    row
      .map((cell, index) =>
        formatTableCell(
          cell,
          columns[index]?.format,
          columns[index]?.currency,
        ).replace(/\t|\n/g, ' '),
      )
      .join('\t'),
  )
  return [header, ...body].join('\n')
}
