import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import type {
  GenerativeUiTableColumn,
  GenerativeUiTableProps,
} from '@/lib/generative-ui/schema'
import {
  filterTableRows,
  formatTableCell,
  formatTableSummary,
  sortTableRows,
  summarizeTableColumn,
  type TableSort,
  tableToTsv,
} from '@/lib/generative-ui/table'
import { cn } from '@/lib/utils'

const filterInputClass =
  'h-8 w-full max-w-56 min-w-0 rounded-md border border-hairline bg-pure-white px-2.5 text-[13px] text-ink placeholder:text-stone focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue'

function columnAlignment(
  column: GenerativeUiTableColumn,
): 'left' | 'center' | 'right' {
  if (column.align) return column.align
  if (
    column.format === 'number' ||
    column.format === 'currency' ||
    column.format === 'percent'
  ) {
    return 'right'
  }
  return 'left'
}

const ALIGN_CLASS = {
  left: 'text-left',
  center: 'text-center',
  right: 'text-right',
} as const

export function DataTableView({ props }: { props: GenerativeUiTableProps }) {
  const [sort, setSort] = useState<TableSort | null>(null)
  const [query, setQuery] = useState('')
  const [selected, setSelected] = useState<Set<number>>(() => new Set())
  const [copied, setCopied] = useState(false)
  const timerRef = useRef<number | null>(null)
  const baseId = useId()

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  const rowIndex = useMemo(
    () => new Map(props.rows.map((row, index) => [row, index])),
    [props.rows],
  )
  const filtered = useMemo(
    () => filterTableRows(props.rows, props.columns, query),
    [props.rows, props.columns, query],
  )
  const visible = useMemo(() => sortTableRows(filtered, sort), [filtered, sort])
  const hasSummary = props.columns.some((column) => column.summary)
  const selectable = props.selectable === true
  const visibleOriginalIndices = visible
    .map((row) => rowIndex.get(row))
    .filter((index): index is number => index !== undefined)
  const allVisibleSelected =
    selectable &&
    visibleOriginalIndices.length > 0 &&
    visibleOriginalIndices.every((index) => selected.has(index))

  const toggleSort = (columnIndex: number) => {
    setSort((current) => {
      if (!current || current.column !== columnIndex) {
        return { column: columnIndex, direction: 'asc' }
      }
      if (current.direction === 'asc') {
        return { column: columnIndex, direction: 'desc' }
      }
      return null
    })
  }

  const toggleRow = (index: number) => {
    setSelected((current) => {
      const next = new Set(current)
      if (next.has(index)) next.delete(index)
      else next.add(index)
      return next
    })
  }

  const toggleAllVisible = () => {
    setSelected((current) => {
      const next = new Set(current)
      if (allVisibleSelected) {
        for (const index of visibleOriginalIndices) next.delete(index)
      } else {
        for (const index of visibleOriginalIndices) next.add(index)
      }
      return next
    })
  }

  const handleCopy = () => {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return
    const rowsToCopy =
      selected.size > 0
        ? visible.filter((row) => {
            const index = rowIndex.get(row)
            return index !== undefined && selected.has(index)
          })
        : visible
    void navigator.clipboard
      .writeText(tableToTsv(props.columns, rowsToCopy))
      .then(() => {
        setCopied(true)
        if (timerRef.current !== null) window.clearTimeout(timerRef.current)
        timerRef.current = window.setTimeout(() => setCopied(false), 1500)
      })
      .catch(() => {})
  }

  const filterId = `${baseId}-filter`
  const captionText = props.title ?? 'Tabel data'

  return (
    <section className="flex min-w-0 flex-col gap-2">
      <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
        {props.title ? (
          <h4 className="min-w-0 text-[14px] font-semibold leading-snug text-ink">
            {props.title}
          </h4>
        ) : (
          <span />
        )}
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          {props.filterable ? (
            <input
              id={filterId}
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="Filter baris…"
              aria-label={`Filter ${captionText}`}
              className={filterInputClass}
            />
          ) : null}
          <Button type="button" variant="ghost" size="sm" onClick={handleCopy}>
            {copied
              ? 'Tersalin'
              : selected.size > 0
                ? `Salin terpilih (${selected.size})`
                : 'Salin'}
          </Button>
        </div>
      </div>

      {props.filterable || selectable ? (
        <p className="text-[12px] tabular-nums text-stone">
          {visible.length === props.rows.length
            ? `${props.rows.length} baris`
            : `${visible.length} dari ${props.rows.length} baris`}
          {selectable && selected.size > 0 ? ` · ${selected.size} dipilih` : ''}
        </p>
      ) : null}

      <div className="min-w-0 overflow-x-auto">
        <table className="w-full border-collapse text-[13px]">
          <caption className="sr-only">{captionText}</caption>
          <thead>
            <tr>
              {selectable ? (
                <th scope="col" className="w-8 px-2 py-1.5">
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleAllVisible}
                    aria-label="Pilih semua baris yang tampil"
                    className="h-4 w-4 cursor-pointer accent-notion-blue"
                  />
                </th>
              ) : null}
              {props.columns.map((column, columnIndex) => {
                const activeSort =
                  sort?.column === columnIndex ? sort.direction : null
                return (
                  <th
                    key={column.label}
                    scope="col"
                    aria-sort={
                      column.sortable
                        ? activeSort === 'asc'
                          ? 'ascending'
                          : activeSort === 'desc'
                            ? 'descending'
                            : 'none'
                        : undefined
                    }
                    className={cn(
                      'whitespace-nowrap border-b border-hairline-strong px-2.5 py-1.5 text-[12px] font-medium text-stone',
                      ALIGN_CLASS[columnAlignment(column)],
                    )}
                  >
                    {column.sortable ? (
                      <button
                        type="button"
                        onClick={() => toggleSort(columnIndex)}
                        className={cn(
                          'inline-flex items-center gap-1 rounded-sm font-medium text-stone transition-colors duration-200 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-notion-blue',
                          activeSort && 'text-ink',
                        )}
                      >
                        {column.label}
                        <span aria-hidden="true" className="text-[11px]">
                          {activeSort === 'asc'
                            ? '↑'
                            : activeSort === 'desc'
                              ? '↓'
                              : '↕'}
                        </span>
                      </button>
                    ) : (
                      column.label
                    )}
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {visible.map((row) => {
              const originalIndex = rowIndex.get(row) ?? -1
              const isSelected = selected.has(originalIndex)
              return (
                <tr
                  key={originalIndex}
                  className={cn(
                    'border-b border-hairline',
                    isSelected && 'bg-sky-tint/50',
                  )}
                >
                  {selectable ? (
                    <td className="px-2 py-1.5">
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleRow(originalIndex)}
                        aria-label={`Pilih baris ${originalIndex + 1}`}
                        className="h-4 w-4 cursor-pointer accent-notion-blue"
                      />
                    </td>
                  ) : null}
                  {props.columns.map((column, columnIndex) => (
                    <td
                      key={column.label}
                      className={cn(
                        'whitespace-nowrap px-2.5 py-1.5 leading-relaxed text-ink',
                        ALIGN_CLASS[columnAlignment(column)],
                        column.format &&
                          column.format !== 'text' &&
                          'tabular-nums',
                      )}
                    >
                      {formatTableCell(
                        row[columnIndex] ?? null,
                        column.format,
                        column.currency,
                      )}
                    </td>
                  ))}
                </tr>
              )
            })}
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={props.columns.length + (selectable ? 1 : 0)}
                  className="px-2.5 py-3 text-[13px] text-stone"
                >
                  Tidak ada baris yang cocok.
                </td>
              </tr>
            ) : null}
          </tbody>
          {hasSummary ? (
            <tfoot>
              <tr>
                {selectable ? <td className="px-2 py-1.5" /> : null}
                {props.columns.map((column, columnIndex) => {
                  const summaryValue = column.summary
                    ? summarizeTableColumn(visible, columnIndex, column.summary)
                    : null
                  return (
                    <td
                      key={column.label}
                      className={cn(
                        'whitespace-nowrap border-t border-hairline-strong px-2.5 py-1.5 font-medium text-ink',
                        ALIGN_CLASS[columnAlignment(column)],
                      )}
                    >
                      {column.summary
                        ? formatTableSummary(summaryValue, column)
                        : ''}
                    </td>
                  )
                })}
              </tr>
            </tfoot>
          ) : null}
        </table>
      </div>

      {props.caption ? (
        <p className="text-[12px] leading-snug text-stone">{props.caption}</p>
      ) : null}
    </section>
  )
}
