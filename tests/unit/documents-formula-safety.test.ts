import { describe, expect, it } from 'vitest'
import { validateSpreadsheetFormula } from '../../src/lib/documents/formula-safety'
import { parseDocumentSpec } from '../../src/lib/documents/spec'

describe('spreadsheet formula safety', () => {
  it('accepts supported safe formulas and internal cross-sheet references', () => {
    const allowedSheets = ['Pengeluaran', 'Ringkasan']
    const valid = [
      'SUM(B2:B10)',
      '=AVERAGE(C2:C5)',
      'MIN(A2:A9)',
      'MAX(A2:A9)',
      'COUNT(B2:B20)',
      'IF(B2>C2,"Over","OK")',
      'ROUND((B2-C2)/B2, 2)',
      'Pengeluaran!C5',
      "'Pengeluaran'!D2:D4",
      'IFERROR(B2/C2,0)',
    ]
    for (const formula of valid) {
      const result = validateSpreadsheetFormula(formula, allowedSheets)
      expect(result.ok).toBe(true)
    }
  })

  it('rejects external references, DDE, URLs, macros, and unsafe functions', () => {
    const allowedSheets = ['Data']
    const unsafe = [
      '[Other.xlsx]Sheet1!A1',
      "CMD|'/C calc'!A0",
      'WEBSERVICE("https://example.com")',
      'FILTERXML(A1,"//x")',
      'HYPERLINK("https://evil.example","Click")',
      'INDIRECT("A1")',
      'EVALUATE("1+1")',
      'CALL("kernel32","ExitProcess")',
      '\\\\server\\share\\file.xlsx',
      'powershell|calc',
      'UnknownSheet!A1',
      'SUM(A1:A2',
      '+SUM(A1:A2)',
      '@SUM(A1:A2)',
    ]
    for (const formula of unsafe) {
      const result = validateSpreadsheetFormula(formula, allowedSheets)
      expect(result.ok).toBe(false)
    }
  })

  it('keeps user strings starting with = as plain text in workbook spec', () => {
    const parsed = parseDocumentSpec({
      format: 'xlsx',
      title: 'Safety Check',
      worksheets: [
        {
          name: 'Data',
          columns: [{ header: 'Note' }, { header: 'Value' }],
          rows: [['=CMD|calc!A0', 100]],
        },
      ],
    })
    expect(parsed.ok).toBe(true)
    if (parsed.ok && parsed.spec.format === 'xlsx') {
      expect(parsed.spec.worksheets[0].rows[0][0]).toBe('=CMD|calc!A0')
    }
  })
})
