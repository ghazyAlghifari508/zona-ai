import { MAX_XLSX_FORMULA_LENGTH } from './limits'

export const ALLOWED_XLSX_FUNCTIONS = new Set([
  'SUM',
  'AVERAGE',
  'MIN',
  'MAX',
  'COUNT',
  'COUNTA',
  'COUNTIF',
  'SUMIF',
  'IF',
  'AND',
  'OR',
  'NOT',
  'ROUND',
  'ROUNDUP',
  'ROUNDDOWN',
  'ABS',
  'SQRT',
  'POWER',
  'MOD',
  'INT',
  'MEDIAN',
  'SUMPRODUCT',
  'IFERROR',
  'ISBLANK',
  'ISNUMBER',
])

const UNSAFE_PATTERNS: ReadonlyArray<{ pattern: RegExp; reason: string }> = [
  { pattern: /[[\]]/, reason: 'External workbook references are not allowed' },
  {
    pattern: /(?:https?|ftp|file|javascript|vbscript|data):/i,
    reason: 'External URLs and protocols are not allowed in formulas',
  },
  { pattern: /\\\\/, reason: 'UNC network paths are not allowed in formulas' },
  {
    pattern: /\|/,
    reason: 'DDE pipe expressions are not allowed in formulas',
  },
  {
    pattern: /\b(?:cmd|powershell|mshta|wscript|cscript|rundll32)\b/i,
    reason: 'Executable commands are not allowed in formulas',
  },
]

function containsControlChar(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i)
    if (code <= 0x1f || code === 0x7f) return true
  }
  return false
}

const ALLOWED_CHARS_REGEX = /^[A-Za-z0-9_$:.,()+\-*/^%=<>&!'"\s]+$/

export type FormulaValidationResult =
  | { ok: true; formula: string }
  | { ok: false; reason: string }

function stripStringLiterals(expression: string): string {
  return expression.replace(/"(?:[^"]|"")*"/g, '""')
}

function stripQuotedSheetNames(expression: string): string {
  return expression.replace(/'(?:[^']|'')*'/g, 'SHEET_REF')
}

function hasBalancedParentheses(expression: string): boolean {
  let depth = 0
  for (const ch of expression) {
    if (ch === '(') depth += 1
    else if (ch === ')') {
      depth -= 1
      if (depth < 0) return false
    }
  }
  return depth === 0
}

function extractSheetReferences(expression: string): string[] {
  const names: string[] = []
  const quotedPattern = /'((?:[^']|'')*)'!/g
  let match: RegExpExecArray | null = quotedPattern.exec(expression)
  while (match !== null) {
    names.push(match[1].replace(/''/g, "'"))
    match = quotedPattern.exec(expression)
  }
  const withoutQuoted = stripQuotedSheetNames(expression)
  const barePattern = /(?<![A-Za-z0-9_])([A-Za-z_][A-Za-z0-9_.]*)!/g
  match = barePattern.exec(withoutQuoted)
  while (match !== null) {
    const candidate = match[1]
    if (candidate !== 'SHEET_REF') names.push(candidate)
    match = barePattern.exec(withoutQuoted)
  }
  return names
}

export function validateSpreadsheetFormula(
  rawFormula: string,
  allowedSheetNames?: readonly string[],
): FormulaValidationResult {
  if (typeof rawFormula !== 'string') {
    return { ok: false, reason: 'Formula must be a string' }
  }
  const trimmed = rawFormula.trim()
  const formula = trimmed.startsWith('=') ? trimmed.slice(1).trim() : trimmed
  if (!formula) {
    return { ok: false, reason: 'Formula cannot be empty' }
  }
  if (formula.length > MAX_XLSX_FORMULA_LENGTH) {
    return {
      ok: false,
      reason: `Formula exceeds maximum length of ${MAX_XLSX_FORMULA_LENGTH} characters`,
    }
  }
  if (formula.startsWith('+') || formula.startsWith('@')) {
    return {
      ok: false,
      reason: 'Formula must not start with unsafe prefix characters',
    }
  }

  if (containsControlChar(formula)) {
    return {
      ok: false,
      reason: 'Control characters are not allowed in formulas',
    }
  }
  for (const rule of UNSAFE_PATTERNS) {
    if (rule.pattern.test(formula)) {
      return { ok: false, reason: rule.reason }
    }
  }

  const withoutStrings = stripStringLiterals(formula)
  if (!ALLOWED_CHARS_REGEX.test(withoutStrings)) {
    return { ok: false, reason: 'Formula contains disallowed characters' }
  }
  if (!hasBalancedParentheses(withoutStrings)) {
    return { ok: false, reason: 'Formula has unbalanced parentheses' }
  }

  const sheetRefs = extractSheetReferences(withoutStrings)
  if (allowedSheetNames && sheetRefs.length > 0) {
    const normalizedAllowed = new Set(
      allowedSheetNames.map((name) => name.toLowerCase()),
    )
    for (const ref of sheetRefs) {
      if (!normalizedAllowed.has(ref.toLowerCase())) {
        return {
          ok: false,
          reason: `Formula references unknown or external worksheet "${ref}"`,
        }
      }
    }
  }

  const sanitizedForFuncs = stripQuotedSheetNames(withoutStrings)
  const funcCallPattern = /([A-Za-z_][A-Za-z0-9_.]*)\s*\(/g
  let funcMatch: RegExpExecArray | null =
    funcCallPattern.exec(sanitizedForFuncs)
  while (funcMatch !== null) {
    const fnName = funcMatch[1].toUpperCase()
    if (!ALLOWED_XLSX_FUNCTIONS.has(fnName)) {
      return {
        ok: false,
        reason: `Unsupported or disallowed spreadsheet function "${funcMatch[1]}"`,
      }
    }
    funcMatch = funcCallPattern.exec(sanitizedForFuncs)
  }

  return { ok: true, formula }
}

export function neutralizeCsvLeadingChar(value: string): string {
  return value.replaceAll('\0', '')
}
